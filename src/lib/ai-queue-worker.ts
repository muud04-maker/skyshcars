/*
  Cron worker for the 60-second AI reply queue.
  Picks chats whose deadline has passed, re-checks the cancel rules (staff reply / HUMAN / paused /
  archived / nothing to answer), then lets the ONE reply engine produce a single reply.

  Safety:
  - one bad chat can never stop the others (each item is isolated),
  - a failed send retries up to 3 times (60s apart) and is then handed to staff with a visible reason,
  - duplicate cron runs are safe (engine lock + answered marker + clearing the deadline).
*/
import { db,one,rows } from './db';
import { flagForStaff } from './conversation-state';
import { runReplyEngine } from './sales-engine';
import { shouldCancelQueued } from './ai-rules/ai-queue';

const MAX_ATTEMPTS = 3;

export async function processDueAiReplies(limit = 25) {
  if(await import('./automation-pause').then(m=>m.isAutomationPaused())) return [];
  const due = await rows<any>(`SELECT s.conversation_id, s.ai_paused_until, UNIX_TIMESTAMP(s.last_staff_at) staff_at,
      COALESCE(s.pending_attempts,0) attempts, s.pending_generation, c.mode, c.archived_at,
      (SELECT COALESCE(MAX(m.id),0) FROM messages m WHERE m.conversation_id=c.id AND m.sender='customer' AND m.direction='inbound') last_inbound,
      (SELECT COALESCE(MAX(m.id),0) FROM messages m WHERE m.conversation_id=c.id AND m.sender IN ('ai','human') AND m.direction='outbound' AND COALESCE(m.delivery_status,'')<>'failed') last_outbound,
      (SELECT UNIX_TIMESTAMP(MAX(m.created_at)) FROM messages m WHERE m.conversation_id=c.id AND m.sender='customer' AND m.direction='inbound') last_inbound_at
    FROM conversation_state s JOIN conversations c ON c.id=s.conversation_id
    WHERE s.pending_ai_reply_at IS NOT NULL AND s.pending_ai_reply_at <= NOW()
    ORDER BY s.pending_ai_reply_at ASC LIMIT ${Math.max(1, Math.min(100, Number(limit) || 25))}`).catch(() => []);
  const results: any[] = [];
  async function lane(){
  while (due.length) {
    const r=due.shift()!;
    const id = Number(r.conversation_id);
    const generation=r.pending_generation??null;
    async function settle(note:string,attempts=0,retry=false){
      const [changed]:any=await db().execute(`UPDATE conversation_state SET pending_last_result=?,pending_last_attempt_at=NOW(),
        pending_attempts=?, pending_ai_reply_at=IF(?,DATE_ADD(NOW(),INTERVAL 60 SECOND),NULL),
        pending_generation=IF(?,pending_generation,NULL)
        WHERE conversation_id=? AND pending_generation <=> ? AND pending_ai_reply_at<=NOW()`,
        [note.slice(0,200),attempts,retry?1:0,retry?1:0,id,generation]);
      return changed.affectedRows===1;
    }
    try {
      const paused = r.ai_paused_until ? new Date(r.ai_paused_until).getTime() > Date.now() : false;
      const verdict = shouldCancelQueued({
        mode: r.mode, paused, archived: !!r.archived_at,
        lastInboundId: r.last_inbound, lastOutboundId: r.last_outbound,
        lastInboundAtMs: Number(r.last_inbound_at || 0) * 1000, lastStaffAtMs: Number(r.staff_at || 0) * 1000,
      });
      if (verdict.cancel) {
        await settle('cancelled: '+verdict.reason);
        results.push({ conversation_id: id, action: 'cancelled', reason: verdict.reason });
        continue;
      }
      const res: any = await runReplyEngine(id, { trigger: 'sweep', generation }).catch((e) => ({ status: 'failed', reason: String(e?.message || e) }));
      if(res.reason==='locked') continue;
      if(res.status==='failed'||['not_configured','send_blocked'].includes(res.reason)){
        const attempts=Number(r.attempts||0)+1;
        const retry=attempts<MAX_ATTEMPTS;
        const changed=await settle((retry?'failed':'gave_up')+': '+String(res.reason||'error'),attempts,retry);
        if(changed&&!retry) await flagForStaff(id, 'AI could not send its reply after 3 attempts');
        results.push({conversation_id:id,action:retry?'retry':'gave_up',attempts});
        continue;
      }
      await settle(res.status+': '+String(res.reason||''));
      results.push({ conversation_id: id, action: 'processed', status: res?.status, reason: res?.reason });
    } catch (e: any) {
      // Isolate failures: one bad chat must not stop the rest.
      console.error('QUEUE_PROCESS_ERROR',id);
      results.push({ conversation_id: id, action: 'error', reason: String(e?.message || e) });
    }
  }
  }
  await Promise.all(Array.from({length:Math.min(3,due.length)},lane));
  return results;
}

// Webhook post-response work cannot send. Cron still owns recovery if the process stops.
export async function preparePendingReply(id:number){
  const pending=await one<any>(`SELECT s.pending_generation FROM conversation_state s JOIN conversations c ON c.id=s.conversation_id
    WHERE c.id=? AND c.archived_at IS NULL AND c.mode IN ('ai','both')
    AND s.pending_ai_reply_at>DATE_ADD(NOW(), INTERVAL 8 SECOND)
    AND s.pending_ai_reply_at<=DATE_ADD(NOW(),INTERVAL 55 SECOND)
    AND COALESCE(s.paused_by,'')<>'supervisor_wait'`,[id]);
  if(pending?.pending_generation && !await import('./automation-pause').then(m=>m.isAutomationPaused())){
    const res=await runReplyEngine(id,{trigger:'sweep',prepareOnly:true,generation:pending.pending_generation});
    if(res.status==='failed') await import('./agent-events').then(m=>m.agentEvent(id,null,'draft_error','failed',{reason:'Could not prepare draft; retry at deadline'}));
  }
}

// Recover a missed post-response draft without moving the customer's deadline.
export async function recoverDrafts(){
  const {ensureTurns}=await import('./turn-oversight');
  await ensureTurns();
  await db().execute('DELETE FROM sales_turn_reviews WHERE created_at<NOW()-INTERVAL 30 DAY LIMIT 200');
  const pending=await rows<any>(`SELECT s.conversation_id FROM conversation_state s
    WHERE s.pending_generation IS NOT NULL AND s.pending_ai_reply_at BETWEEN DATE_ADD(NOW(),INTERVAL 35 SECOND) AND DATE_ADD(NOW(),INTERVAL 54 SECOND)
    AND (s.lock_until IS NULL OR s.lock_until<NOW())
    AND NOT EXISTS(SELECT 1 FROM sales_turn_reviews r WHERE r.conversation_id=s.conversation_id AND r.inbound_id=(SELECT MAX(id) FROM messages WHERE conversation_id=s.conversation_id AND direction='inbound'))
    ORDER BY s.pending_ai_reply_at LIMIT 2`);
  await Promise.allSettled(pending.map(r=>preparePendingReply(Number(r.conversation_id))));
}
