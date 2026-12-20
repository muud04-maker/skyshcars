import { db, one, rows } from './db';
let ready: Promise<void> | null = null;
/** Persistent explicit admin exclusions from the WhatsApp follow-up desk. */
export function ensureSalesInboxSchema() {
  if (!ready) ready = db().execute(`CREATE TABLE IF NOT EXISTS whatsapp_followup_exclusions(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    conversation_id BIGINT UNSIGNED NOT NULL,
    customer_id BIGINT UNSIGNED NULL,
    reason VARCHAR(500) NULL,
    excluded_by VARCHAR(191) NULL,
    active TINYINT NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_followup_exclusion_conversation(conversation_id), INDEX(customer_id,active)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).then(() => undefined).catch(e => { ready = null; throw e; });
  return ready;
}
export async function listFollowupExclusions(activeOnly = true) {
  await ensureSalesInboxSchema();
  return rows<any>(`SELECT e.id,e.conversation_id,e.customer_id,e.reason,e.excluded_by,e.active,e.created_at,e.updated_at,c.full_name,c.phone FROM whatsapp_followup_exclusions e LEFT JOIN conversations co ON co.id=e.conversation_id LEFT JOIN customers c ON c.id=co.customer_id ${activeOnly ? 'WHERE e.active=1' : ''} ORDER BY e.updated_at DESC LIMIT 500`);
}
export async function excludeFollowup(conversationId: number, actor: string, reason = '') {
  await ensureSalesInboxSchema();
  const c: any = await one<any>('SELECT id,customer_id FROM conversations WHERE id=? LIMIT 1', [Number(conversationId)]);
  if (!c) throw new Error('Conversation not found');
  await db().execute(`INSERT INTO whatsapp_followup_exclusions(conversation_id,customer_id,reason,excluded_by,active) VALUES(?,?,?,?,1)
    ON DUPLICATE KEY UPDATE customer_id=VALUES(customer_id),reason=VALUES(reason),excluded_by=VALUES(excluded_by),active=1`,
    [Number(conversationId), c.customer_id || null, String(reason || '').trim().slice(0, 500) || null, String(actor || 'admin').slice(0, 191)]);
  return { ok: true, conversation_id: Number(conversationId), excluded: true };
}
export async function restoreFollowup(conversationId: number) {
  await ensureSalesInboxSchema();
  await db().execute('UPDATE whatsapp_followup_exclusions SET active=0 WHERE conversation_id=?', [Number(conversationId)]);
  return { ok: true, conversation_id: Number(conversationId), excluded: false };
}
