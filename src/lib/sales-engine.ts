import { reviewedReply,reserveSend,finishSend,afterAccepted } from './turn-oversight';
import { refreshCustomerMemory } from './customer-memory';
/*
  Production wiring of the ONE reply path (logic: ai-rules/engine-core.ts).
  Every trigger uses it: WhatsApp webhook, Messenger webhook, return-to-AI catch-up, "AI reply now",
  the pause sweeper. Lock, burst merge, answered marker, reply rule, welcome-once and link filter live in the core.
*/
import { one, rows } from './db';
import { outbound } from './conversations';
import { agentEvent } from './agent-events';
import { sendWhatsApp, whatsappConfigured } from './meta';
import { flagForStaff, getState, markAnswered, pauseAi, saveSlots, setCurrentCar, tryLock, unlock } from './conversation-state';
import { staffPauseMinutes } from './staff';
import { holdTextFor, welcomeLinesFor } from './language-detect';
import { resolveForBurst } from './referrals';
import { runEngine, type EngineDeps, type EngineResult, type Trigger } from './ai-rules/engine-core';
import { claimWelcome, releaseWelcome, welcomeAlreadySent, welcomeConfig } from './welcome';
import { composeReply } from './sales-compose';
import { sendPlannedPhotos } from './whatsapp-photos';
import { detectStockPriceContradiction, detectRequestedYearMismatch } from './automatic-supervision-rules';

export type { EngineResult, Trigger };
const STALE_HOURS = 24; // WhatsApp customer-service window

const deps: EngineDeps = {
  sleep: ms => new Promise(r => setTimeout(r, ms)),
  now: () => Date.now(),
  loadConversation: async id => {
    const c = await one<any>(`SELECT id,channel,external_user_id,mode,customer_id FROM conversations WHERE id=? LIMIT 1`, [id]);
    return c ? { id: Number(c.id), channel: c.channel, external_user_id: String(c.external_user_id || ''), mode: c.mode, customer_id: c.customer_id ? Number(c.customer_id) : null } : null;
  },
  tryLock: id => tryLock(id),
  unlock: (id, t) => unlock(id, t),
  getState: async id => { const s = await getState(id); return { needs_staff:s.needs_staff,needs_staff_reason:s.needs_staff_reason,blocked:s.paused_by==='supervisor_wait'||(s.paused_by==='admin' && Number(s.ai_paused_until)>Date.now()),answered_through_id: s.answered_through_id, ai_paused_until: s.ai_paused_until ? s.ai_paused_until.getTime() : null }; },
  lastAnsweredOutboundId: async id => Number((await one<any>(`SELECT MAX(id) id FROM messages WHERE conversation_id=? AND direction='outbound' AND sender IN ('ai','human') AND COALESCE(delivery_status,'')<>'failed'`, [id]))?.id || 0),
  burst: async (id, afterId, ignoreStale=false) => (await rows<any>(`SELECT id,message_type,body,external_message_id FROM messages
      WHERE conversation_id=? AND sender='customer' AND direction='inbound' AND id>? ${ignoreStale ? '' : `AND created_at >= (NOW() - INTERVAL ${STALE_HOURS} HOUR)`}
      ORDER BY id ASC`, [id, afterId])).map(r => ({ ...r, id: Number(r.id) })),
  referralIds: async ids => {
    if (!ids.length) return new Set<number>();
    try { return new Set((await rows<any>(`SELECT message_id FROM chat_referrals WHERE message_id IN (${ids.map(() => '?').join(',')})`, ids)).map(x => Number(x.message_id))); }
    catch { return new Set<number>(); }
  },
  isFirstContact: async (conv, firstId) => {
    const r = conv.customer_id
      ? await one<any>(`SELECT COUNT(*) n FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.customer_id=? AND m.direction='inbound' AND m.id<?`, [conv.customer_id, firstId])
      : await one<any>(`SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND direction='inbound' AND id<?`, [conv.id, firstId]);
    return Number(r?.n || 0) === 0;
  },
  lastOutboundBody: async (id, beforeId) => (await one<any>(`SELECT body FROM messages WHERE conversation_id=? AND direction='outbound' AND sender IN ('ai','human') AND COALESCE(delivery_status,'')<>'failed' AND id<? ORDER BY id DESC LIMIT 1`, [id, beforeId]))?.body || null,
  lastAiBody: async (id, beforeId) => (await one<any>(`SELECT body FROM messages WHERE conversation_id=? AND direction='outbound' AND sender='ai' AND COALESCE(delivery_status,'')<>'failed' AND id<? ORDER BY id DESC LIMIT 1`, [id, beforeId]))?.body || null,
  recentOutboundBodies: async (id, beforeId, limit) => (await rows<any>(`SELECT body FROM messages WHERE conversation_id=? AND direction='outbound' AND sender IN ('ai','human') AND COALESCE(delivery_status,'')<>'failed' AND id<? ORDER BY id DESC LIMIT ${Math.max(1,Math.min(10,Number(limit)||5))}`, [id, beforeId])).map((x:any)=>String(x.body||'')).filter(Boolean),
  hasNewerCustomerMessage: async (id, afterId) => !!(await one<any>(`SELECT id FROM messages WHERE conversation_id=? AND sender='customer' AND direction='inbound' AND id>? AND created_at >= (NOW() - INTERVAL ${STALE_HOURS} HOUR) LIMIT 1`, [id, afterId])),
  markAnswered: (id, through) => markAnswered(id, through),
  channelReady: conv => conv.channel === 'website' ? true : conv.channel === 'whatsapp' ? whatsappConfigured() : conv.channel === 'facebook',
  resolveReferral: (conv, burst) => resolveForBurst({ id: conv.id, channel: conv.channel }, burst.map(b => Number(b.id))),
  setCurrentCar: (id, vehicleId, source) => setCurrentCar(id, vehicleId, source),
  saveReferralHint: async (id, hint) => {
    const state = await getState(id);
    await saveSlots(id, { ...(state.slots || {}), referral_hint: { ...hint, saved_at: Date.now() } });
  },
  holdForStaff: async (id) => { const minutes = await staffPauseMinutes().catch(() => 15); await pauseAi(id, minutes, 'ai_hold'); },
  lastStaffBody: async (id) => (await one<any>(`SELECT body FROM messages WHERE conversation_id=? AND sender='human' AND direction='outbound' ORDER BY id DESC LIMIT 1`, [id]))?.body || null,
  // Languages we do not hardcode are generated once through DeepSeek and cached (see language-detect.ts).
  holdText: (lang) => holdTextFor(lang),
  welcomeBlockText: async (lang) => { const { site, group } = await welcomeLinesFor(lang); return `${group}\n${site}`; },
  turnState: async (id) => {
    const r = await one<any>(`SELECT
      (SELECT COALESCE(MAX(m.id),0) FROM messages m WHERE m.conversation_id=? AND m.sender='customer' AND m.direction='inbound') last_in,
      (SELECT COALESCE(MAX(m.id),0) FROM messages m WHERE m.conversation_id=? AND m.sender IN ('ai','human') AND m.direction='outbound' AND COALESCE(m.delivery_status,'')<>'failed') last_out,
      (SELECT UNIX_TIMESTAMP(MAX(m.created_at)) FROM messages m WHERE m.conversation_id=? AND m.sender='customer' AND m.direction='inbound') last_in_at,
      (SELECT UNIX_TIMESTAMP(s2.last_staff_at) FROM conversation_state s2 WHERE s2.conversation_id=?) staff_at`, [id, id, id, id]).catch(() => null);
    return {
      lastInboundId: Number(r?.last_in || 0), lastOutboundId: Number(r?.last_out || 0),
      lastInboundAtMs: Number(r?.last_in_at || 0) * 1000, lastStaffAtMs: Number(r?.staff_at || 0) * 1000,
    };
  },
  welcomeConfig: () => welcomeConfig(),
  welcomeAlreadySent: key => welcomeAlreadySent(key),
  claimWelcome: (key, cid, convId) => claimWelcome(key, cid, convId),
  releaseWelcome: key => releaseWelcome(key),
  compose: i => reviewedReply(i,false),
  finishSend,afterAccepted,
  sendText: async (conv, text) => {
    if (conv.channel === 'whatsapp') return sendWhatsApp(conv.external_user_id, text);
    if (conv.channel === 'website') return null;
    const { sendMessenger } = await import('./facebook');
    const acknowledgement=await sendMessenger(conv.external_user_id, text);
    if(!acknowledgement) throw new Error('Missing Messenger acknowledgement');
    return acknowledgement;
  },
  storeOutbound: async (id, text, o) => {
    const messageId=await outbound(id, 'ai', text, o.model || undefined, { externalId: o.externalId || null, status: o.status || null, error: o.error || null });
    if(o.status!=='failed'){
      await refreshCustomerMemory(id).catch(()=>null);
      await import('./agent-control').then(m=>m.verifyAppliedGuidance(id,messageId,text)).catch(()=>0);
      try{
        const vehicle=await one<any>(`SELECT v.stock_no,v.price_usd,v.brand,v.model
          FROM conversations c JOIN conversation_state s ON s.conversation_id=c.id JOIN vehicles v ON v.id=s.current_vehicle_id
          WHERE c.id=? LIMIT 1`,[id]);
        const mismatch=detectStockPriceContradiction(text,vehicle);
        if(mismatch)await agentEvent(id,null,'price_mismatch','failed',mismatch);
        try{const lastCustomer=await one<any>(`SELECT body FROM messages WHERE conversation_id=? AND sender='customer' AND direction='inbound' ORDER BY id DESC LIMIT 1`,[id]); const ym=detectRequestedYearMismatch(lastCustomer?.body||'',text); if(ym) await agentEvent(id,null,'vehicle_year_mismatch','failed',ym);}catch{}
        try{const lastCustomer=await one<any>(`SELECT body FROM messages WHERE conversation_id=? AND sender='customer' AND direction='inbound' ORDER BY id DESC LIMIT 1`,[id]); if(lastCustomer?.body) await agentEvent(id,null,'reply_quality_review','ok',{message_id:messageId,customer_text:String(lastCustomer.body).slice(0,2000),reply_text:String(text||'').slice(0,6000)});}catch{}
      }catch{}
    }
    return messageId;
  },
  sendPhotos: async (conv, id, plan) => {
    if (conv.channel === 'whatsapp') await sendPlannedPhotos(conv.external_user_id, id, plan);
    if (conv.channel === 'website' && plan?.status === 'sending' && plan.images?.length) {
      const sendWeb = async (item: any) => {
        for (let i = 0; i < item.images.length; i++) {
          const caption = i === 0 ? String(item.caption || '') : `${item.title || 'Vehicle'} | photo ${i + 1}`;
          await outbound(id, 'ai', caption, 'website-sales-ai', { type: 'image', mediaUrl: item.images[i], status: 'delivered' });
        }
        const extras = item.more || [];
        for (const extra of extras.slice(0, 1)) await sendWeb(extra);
      };
      await sendWeb(plan);
    }
  },
  flagStaff: (id, reason) => flagForStaff(id, reason),
  event: (id, ext, type, status, details) => agentEvent(id, ext, type, status, details).catch(() => {}) as any,
};

/** Produce and send at most one reply for the unanswered customer burst of this chat. */
export async function runReplyEngine(conversationId: number, opts: { trigger: Trigger; force?: boolean; generation?:string|null; prepareOnly?:boolean } = { trigger: 'webhook' }): Promise<EngineResult> {
  const setting=await one<any>("SELECT enabled FROM agent_control_settings WHERE agent='sales' LIMIT 1").catch(()=>null);
  if(setting&&Number(setting.enabled)!==1)return { status:'skipped', reason:'agent_disabled' };
  const local:EngineDeps={...deps,
    sendPhotos:async(conv,id,plan)=>{
      if(conv.channel==='facebook' && plan?.status==='sending'){
        const {sendMessengerPhoto}=await import('./facebook');
        for(const item of [plan,...(plan.more||[])]) for(const url of item.images){
          const fresh=await deps.loadConversation(id);
          if(!fresh || !['ai','both'].includes(fresh.mode)) return;
          const ext=await sendMessengerPhoto(conv.external_user_id,url);
          await outbound(id,'ai',item.title||'Vehicle photo','sales',{type:'image',mediaUrl:url,externalId:ext,status:'sent'});
        }
      } else await deps.sendPhotos(conv,id,plan);
    },
    compose:i=>reviewedReply(i,!!opts.prepareOnly,opts.generation),
    reserveSend:(id,last,token,d)=>reserveSend(id,last,token,d,opts.generation)};
  return runEngine(local, conversationId, {...opts,queued:opts.generation!==undefined});
}

/** Called from webhooks: never throws. */
export function scheduleReply(conversationId: number, trigger: Trigger = 'webhook') {
  return runReplyEngine(conversationId, { trigger }).catch(e => { console.error('REPLY_ENGINE', e); return { status: 'failed' } as EngineResult; });
}

/**
 * Part 6: after a staff pause expires, let the AI answer a customer who is still waiting.
 * Run from the automation cron so the AI returns by itself without waiting for a new message.
 */
export async function sweepDuePauses(limit = 25) {
  const due = await rows<any>(`SELECT c.id FROM conversations c
    JOIN conversation_state s ON s.conversation_id=c.id
    WHERE c.mode='ai' AND s.ai_paused_until IS NOT NULL AND s.ai_paused_until <= NOW()
      AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.sender='customer' AND m.direction='inbound' AND m.id > s.answered_through_id)
    ORDER BY s.ai_paused_until ASC LIMIT ${Math.max(1, Math.min(100, limit))}`).catch(() => []);
  const results: any[] = [];
  for (const r of due) results.push({ conversation_id: Number(r.id), result: await runReplyEngine(Number(r.id), { trigger: 'sweep' }).catch(e => ({ status: 'failed', reason: String(e) })) });
  return results;
}
