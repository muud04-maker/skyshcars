import { db, one, rows } from './db';
import { createGuidance } from './agent-control';
import { scheduleAiReply } from './conversation-state';
import { createWorkflowJob } from './agent-workflow';

let schemaReady: Promise<void> | null = null;
async function ensureReplyWatchdogSchema() {
  if (!schemaReady) schemaReady = (async () => {
    await db().execute(`CREATE TABLE IF NOT EXISTS reply_watchdog_state (
      conversation_id BIGINT UNSIGNED NOT NULL,
      last_inbound_id BIGINT UNSIGNED NOT NULL,
      attempts INT UNSIGNED NOT NULL DEFAULT 0,
      status VARCHAR(24) NOT NULL DEFAULT 'queued',
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (conversation_id,last_inbound_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e => { schemaReady = null; throw e; });
  return schemaReady;
}

/**
 * Automatic Work→Sales reply reminder.  The 60-second queue only knows about chats that still have
 * a pending_ai_reply_at.  This watchdog finds older chats that are genuinely unanswered, removes
 * non-Supervisor pauses/staff flags, writes a customer-specific Work reminder and re-queues Sales.
 * A Supervisor-created SUPERVISOR_WAIT:* hold is the ONLY reason to leave a customer waiting.
 */
export async function processReplyWatchdog(opts: { limit?: number; minAgeMinutes?: number; maxAgeHours?: number; maxAttempts?: number; dryRun?: boolean; resetEscalated?: boolean } = {}) {
  await ensureReplyWatchdogSchema();
  await import('./verified-contacts').then(m => m.ensureVerifiedContactsSchema()).catch(() => null);
  if (opts.resetEscalated) await db().execute("UPDATE reply_watchdog_state SET attempts=0,status='pending' WHERE status='escalated'");
  const limit = Math.max(1, Math.min(40, Number(opts.limit) || 12));
  const minAge = Math.max(0, Math.min(1440, Number(opts.minAgeMinutes ?? 5)));
  const maxAge = Math.max(1, Math.min(24 * 365, Number(opts.maxAgeHours ?? 72)));
  const maxAttempts = Math.max(1, Math.min(8, Number(opts.maxAttempts ?? 3)));
  const due = await rows<any>(`
    SELECT s.conversation_id, c.mode, c.customer_id, c.archived_at,
      COALESCE(s.needs_staff,0) needs_staff, s.needs_staff_reason, s.paused_by, s.ai_paused_until,
      s.pending_ai_reply_at, s.lock_until, li.id last_inbound_id, li.created_at last_inbound_at,
      (SELECT COALESCE(MAX(mo.id),0) FROM messages mo WHERE mo.conversation_id=c.id AND mo.sender IN ('ai','human') AND mo.direction='outbound') last_outbound_id,
      LEFT(COALESCE(li.body,''), 500) last_inbound_body,
      TIMESTAMPDIFF(MINUTE, li.created_at, NOW()) waiting_minutes
    FROM conversation_state s
    JOIN conversations c ON c.id=s.conversation_id
    JOIN messages li ON li.id = (
      SELECT MAX(m.id) FROM messages m WHERE m.conversation_id=c.id AND m.sender='customer'
        AND m.direction='inbound' AND COALESCE(m.body,'') NOT LIKE '[Unsupported message: reaction]%'
        AND COALESCE(m.body,'') NOT LIKE '[Unsupported message: edit]%'
    )
    WHERE c.archived_at IS NULL AND c.mode IN ('ai','both')
      AND COALESCE(s.paused_by,'') <> 'supervisor_wait'
      AND (s.ai_paused_until IS NULL OR s.ai_paused_until<=NOW())
      AND COALESCE(s.pending_last_result,'') NOT LIKE 'gave_up%'
      AND li.id>COALESCE(s.answered_through_id,0)
      AND NOT EXISTS (SELECT 1 FROM messages sys WHERE sys.conversation_id=c.id AND sys.sender='system' AND sys.id>li.id)
      AND li.id > (SELECT COALESCE(MAX(m2.id),0) FROM messages m2 WHERE m2.conversation_id=c.id
        AND m2.sender IN ('ai','human') AND m2.direction='outbound')
      AND s.pending_ai_reply_at IS NULL
      AND (s.lock_until IS NULL OR s.lock_until < NOW())
      AND TIMESTAMPDIFF(MINUTE, li.created_at, NOW()) >= ?
      AND li.created_at >= NOW() - INTERVAL ? HOUR
      AND NOT (COALESCE(s.needs_staff,0)=1 AND COALESCE(s.needs_staff_reason,'') LIKE 'SUPERVISOR_WAIT:%')
      AND NOT (COALESCE(s.paused_by,'')='supervisor_wait' AND (s.ai_paused_until IS NULL OR s.ai_paused_until > NOW()))
      AND NOT EXISTS (SELECT 1 FROM whatsapp_verified_contacts vc
        WHERE vc.conversation_id=c.id OR vc.phone=REPLACE(REPLACE(REPLACE(c.external_user_id,'+',''),' ',''),'-',''))
    ORDER BY li.id ASC LIMIT ?`, [minAge, maxAge, limit]).catch(() => [] as any[]);
  const results: any[] = [];
  for (const r of due) {
    const id = Number(r.conversation_id), lastId = Number(r.last_inbound_id);
    try {
      const prior = await one<any>('SELECT attempts,status FROM reply_watchdog_state WHERE conversation_id=? AND last_inbound_id=? LIMIT 1', [id, lastId]);
      const attempts = Number(prior?.attempts || 0);
      if (attempts >= maxAttempts) {
        if (prior?.status !== 'escalated') {
          await createWorkflowJob({
            customer_id: r.customer_id ? Number(r.customer_id) : null,
            conversation_id: id,
            title: `Customer still unanswered after ${attempts} reminders — Supervisor decision required`,
            question: `Conversation ${id} still has no outbound reply after ${attempts} automatic Work reminders. Customer has waited ${Number(r.waiting_minutes || 0)} minute(s). Last message: ${String(r.last_inbound_body || '').slice(0, 500)}. Decide whether Sales can answer from verified facts or whether this chat must be placed in waiting for staff. Do not leave the customer waiting without an answer.`,
            source_agent: 'work', status: 'supervisor_review', priority: 98,
            work_report: `Reply watchdog: ${attempts} reminders, still needs_reply.`, created_by: 'reply-watchdog',
          });
          await db().execute("UPDATE reply_watchdog_state SET status='escalated' WHERE conversation_id=? AND last_inbound_id=?", [id, lastId]);
        }
        results.push({ conversation_id: id, action: 'escalated_supervisor', attempts });
        continue;
      }
      if (opts.dryRun) { results.push({ conversation_id: id, action: 'would_remind', attempts, waiting_minutes: r.waiting_minutes, last_inbound_id: lastId }); continue; }
      const attemptNo = attempts + 1;
      await db().execute(`INSERT INTO reply_watchdog_state(conversation_id,last_inbound_id,attempts,status) VALUES(?,?,1,'queued')
        ON DUPLICATE KEY UPDATE attempts=attempts+1,status='queued'`, [id, lastId]);
      const waited = Math.max(0, Number(r.waiting_minutes || 0));
      const worked = String(r.last_inbound_body || '').replace(/\s+/g, ' ').slice(0, 260);
      const body = `AUTO WORK REPLY REMINDER (attempt ${attemptNo}). This customer has waited ${waited} minute(s) with no reply: "${worked}". Reply NOW in their language. Use verified facts already supplied and the verified catalogue; never ask again for information the customer already gave. Do not say 'let me confirm' when the facts are available. If they asked for photos of a specific motorcycle, resolve that exact stock and send its photos now. Otherwise answer their exact question and ask ONE simple next-step question that moves them toward choosing/reserving a vehicle. A waiting-for-staff hold is allowed ONLY when Supervisor set SUPERVISOR_WAIT for this chat.`;
      const guidanceId = await createGuidance('work', 'sales', body,
        `Reply watchdog: conversation ${id}, last inbound message #${lastId} at ${String(r.last_inbound_at)}, waiting ${waited} minute(s), no outbound answer. Attempt ${attemptNo}/${maxAttempts}.`,
        'reply-watchdog-work', true, {
          commandKey: `reply-watchdog:${id}:${lastId}:${attemptNo}`,
          scopeType: 'conversation', conversationId: id, customerId: r.customer_id ? Number(r.customer_id) : undefined,
          reason: 'Automatic Work reminder because a customer message is still unanswered after the normal queue window.',
          priority: 96, expiresAt: new Date(Date.now() + 60 * 60 * 1000), persistent: false,
          executionMode: 'guidance', completionCondition: 'Sales sends a real reply to the customer answering their latest message.'
        }).catch(e => { throw new Error('Work reminder failed: ' + String(e?.message || e)); });
      const [claim]:any=await db().execute(`UPDATE conversation_state s JOIN conversations c ON c.id=s.conversation_id
        SET s.pending_ai_reply_at=DATE_ADD(NOW(),INTERVAL 2 SECOND),s.pending_generation=?,s.pending_attempts=0
        WHERE c.id=? AND c.mode IN ('ai','both') AND s.pending_ai_reply_at IS NULL
        AND COALESCE(s.paused_by,'')<>'supervisor_wait' AND (SELECT MAX(id) FROM messages WHERE conversation_id=c.id)=?`,
        [`reply-watchdog-${lastId}-${attemptNo}`,id,lastId]);
      if (!claim.affectedRows) continue;
      results.push({ conversation_id: id, action: 'reminded_and_queued', attempts: attemptNo, guidance_id: guidanceId, waiting_minutes: waited });
    } catch (e: any) {
      results.push({ conversation_id: id, action: 'error', error: String(e?.message || e).slice(0, 300) });
    }
  }
  return { ok: true, checked: due.length, results };
}
