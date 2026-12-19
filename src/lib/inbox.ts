/*
  Server side of the Part 7 inbox: one capped conversation list query (used by the page and the
  polling endpoint), a change cursor, and the small per-chat state row. No websockets - the client
  polls this with a delta and gets a tiny answer when nothing changed.
*/
import { rows, one } from './db';
import { ensureConversationState } from './conversation-state';
import type { InboxRow } from './ai-rules/inbox';
import { redactSensitiveText } from './conversations';

export const INBOX_LIMIT = 300;

/*
  A reaction or an edit is not a message a customer is waiting on. The October dump had 14 of them
  ("[Unsupported message: reaction]" x5, "... edit]" x9), and several of the apparent "18 customers
  still waiting" were exactly these. They are excluded from the waiting/unread maths so the NEEDS REPLY
  badge and the triage list stay honest - the rows themselves are still stored and shown in the thread.
*/
export function actionableInbound(alias: string) {
  return `COALESCE(${alias}.body,'') NOT LIKE '[Unsupported message: reaction]%' AND COALESCE(${alias}.body,'') NOT LIKE '[Unsupported message: edit]%'`;
}

const LIST_SELECT = `
  co.id, co.channel, co.external_user_id, co.mode, co.last_message_at, co.archived_at,
  c.full_name, c.phone, c.country, q.score priority_score, q.label priority_label,
  (SELECT body FROM messages m WHERE m.conversation_id=co.id ORDER BY m.id DESC LIMIT 1) preview,
  CASE WHEN (SELECT COALESCE(MAX(m1.id),0) FROM messages m1 WHERE m1.conversation_id=co.id AND m1.sender='customer' AND m1.direction='inbound' AND ${actionableInbound('m1')})
         > (SELECT COALESCE(MAX(m2.id),0) FROM messages m2 WHERE m2.conversation_id=co.id AND m2.sender IN ('ai','human') AND m2.direction='outbound')
       THEN 1 ELSE 0 END needs_reply,
  (SELECT COALESCE(MAX(m3.id),0) FROM messages m3 WHERE m3.conversation_id=co.id AND m3.sender='customer' AND m3.direction='inbound' AND ${actionableInbound('m3')}) last_inbound_id,
  (SELECT TIMESTAMPDIFF(MINUTE,(SELECT MAX(m4.created_at) FROM messages m4 WHERE m4.conversation_id=co.id AND m4.sender='customer' AND m4.direction='inbound' AND ${actionableInbound('m4')}),NOW())) waiting_minutes,
  s.needs_staff, s.needs_staff_reason, s.ai_paused_until, s.lock_until,
  s.pending_ai_reply_at,
  s.pending_attempts, s.pending_last_result, s.pending_last_attempt_at,
  s.current_vehicle_id, s.answered_through_id, s.last_read_message_id, s.slots,
  (SELECT v.stock_no FROM vehicles v WHERE v.id=s.current_vehicle_id) current_stock_no,
  /* Open staff-task flags feed the practical inbox filters (serious buyers, payment, shipping, photos, sourcing, follow-up). */
  EXISTS(SELECT 1 FROM staff_tasks t WHERE t.conversation_id=co.id AND t.status IN ('pending','in_progress') AND t.request_type='serious_buyer') task_serious,
  EXISTS(SELECT 1 FROM staff_tasks t WHERE t.conversation_id=co.id AND t.status IN ('pending','in_progress') AND t.request_type='serious_buyer' AND COALESCE(t.reason,'') LIKE '%pay%') task_payment,
  EXISTS(SELECT 1 FROM staff_tasks t WHERE t.conversation_id=co.id AND t.status IN ('pending','in_progress') AND t.request_type='freight') task_shipping,
  EXISTS(SELECT 1 FROM staff_tasks t WHERE t.conversation_id=co.id AND t.status IN ('pending','in_progress') AND t.request_type='photo') task_photo,
  EXISTS(SELECT 1 FROM staff_tasks t WHERE t.conversation_id=co.id AND t.status IN ('pending','in_progress') AND t.request_type='sourcing') task_sourcing,
  EXISTS(SELECT 1 FROM staff_tasks t WHERE t.conversation_id=co.id AND t.status IN ('pending','in_progress') AND t.request_type='follow_up') task_followup`;

export async function listConversations(limit = INBOX_LIMIT, opts: { archived?: boolean; query?: string } = {}): Promise<InboxRow[]> {
  await ensureConversationState().catch(() => {});
  // The task flags below need the table; create it on demand (idempotent).
  try { const t = await import('./staff-tasks'); await t.ensureStaffTasksSchema(); } catch { /* filters just won't match */ }
  try { const q = await import('./customer-qualification'); await q.ensureCustomerQualificationSchema(); } catch { /* priority sorting falls back to newest */ }
  const cap = Math.max(1, Math.min(1000, Number(limit) || INBOX_LIMIT));
  const arch = opts.archived ? 'co.archived_at IS NOT NULL' : 'co.archived_at IS NULL';
  const query = String(opts.query || '').trim().toLowerCase();
  const search = query ? ` AND (
    LOWER(COALESCE(c.full_name,'')) LIKE ? OR LOWER(COALESCE(c.phone,'')) LIKE ? OR
    LOWER(COALESCE(co.external_user_id,'')) LIKE ? OR
    EXISTS(SELECT 1 FROM messages sm WHERE sm.conversation_id=co.id AND LOWER(COALESCE(sm.body,'')) LIKE ?)
  )` : '';
  const args = query ? Array(4).fill(`%${query}%`) : [];
  try {
    const list = await rows<any>(`SELECT ${LIST_SELECT}
      FROM conversations co
      LEFT JOIN customers c ON c.id=co.customer_id
      LEFT JOIN conversation_state s ON s.conversation_id=co.id
      LEFT JOIN customer_qualifications q ON q.customer_id=co.customer_id
      WHERE ${arch}${search}
      ORDER BY needs_reply DESC,priority_score IS NULL,priority_score DESC,co.last_message_at DESC,co.id DESC LIMIT ${cap}`, args);
    return list.map(normRow);
  } catch {
    const list = await rows<any>(`SELECT co.id, co.channel, co.external_user_id, co.mode, co.last_message_at, c.full_name, c.phone,
      (SELECT body FROM messages m WHERE m.conversation_id=co.id ORDER BY m.id DESC LIMIT 1) preview,
      CASE WHEN (SELECT COALESCE(MAX(m1.id),0) FROM messages m1 WHERE m1.conversation_id=co.id AND m1.sender='customer' AND m1.direction='inbound' AND ${actionableInbound('m1')})
             > (SELECT COALESCE(MAX(m2.id),0) FROM messages m2 WHERE m2.conversation_id=co.id AND m2.sender IN ('ai','human') AND m2.direction='outbound')
           THEN 1 ELSE 0 END needs_reply,
      (SELECT COALESCE(MAX(m3.id),0) FROM messages m3 WHERE m3.conversation_id=co.id AND m3.sender='customer' AND m3.direction='inbound' AND ${actionableInbound('m3')}) last_inbound_id,
      (SELECT TIMESTAMPDIFF(MINUTE,(SELECT MAX(m4.created_at) FROM messages m4 WHERE m4.conversation_id=co.id AND m4.sender='customer' AND m4.direction='inbound' AND ${actionableInbound('m4')}),NOW())) waiting_minutes
      FROM conversations co LEFT JOIN customers c ON c.id=co.customer_id
      WHERE ${arch}${search}
      ORDER BY co.last_message_at DESC, co.id DESC LIMIT ${cap}`, args);
    return list.map(normRow);
  }
}

function normRow(r: any): InboxRow {
  return {
    ...r,
    preview: redactSensitiveText(r.preview),
    id: Number(r.id),
    needs_reply: Number(r.needs_reply || 0),
    needs_staff: Number(r.needs_staff || 0),
    last_inbound_id: Number(r.last_inbound_id || 0),
    last_read_message_id: Number(r.last_read_message_id || 0),
    current_vehicle_id: r.current_vehicle_id ? Number(r.current_vehicle_id) : null,
    waiting_minutes: r.waiting_minutes == null ? null : Number(r.waiting_minutes),
  };
}

/** Cheap cursor: any change in the conversation rows moves it. */
export async function inboxCursor() {
  try {
    const r = await one<any>(`SELECT COUNT(*) n, COALESCE(MAX(last_message_at),'1970-01-01 00:00:00') m, COALESCE(MAX(mode),'') md FROM conversations`);
    const s = await one<any>(`SELECT COALESCE(MAX(updated_at),'1970-01-01 00:00:00') u FROM conversation_state`).catch(() => null);
    return `${Number(r?.n || 0)}:${String(r?.m || '')}:${String(r?.md || '')}:${String(s?.u || '')}`;
  } catch { return ''; }
}

/** The per-chat state shown in the right-hand context panel. */
export async function conversationStateRow(conversationId: number) {
  await ensureConversationState().catch(() => {});
  try {
    const s = await one<any>(`SELECT s.needs_staff,s.needs_staff_reason,s.ai_paused_until,s.lock_until,s.current_vehicle_id,s.answered_through_id,s.last_read_message_id,s.slots,s.updated_at,
      (SELECT v.stock_no FROM vehicles v WHERE v.id=s.current_vehicle_id) current_stock_no
      FROM conversation_state s WHERE s.conversation_id=? LIMIT 1`, [conversationId]);
    if (!s) return null;
    return { ...s, needs_staff: Number(s.needs_staff || 0), current_vehicle_id: s.current_vehicle_id ? Number(s.current_vehicle_id) : null, answered_through_id: Number(s.answered_through_id || 0), last_read_message_id: Number(s.last_read_message_id || 0) };
  } catch { return null; }
}
