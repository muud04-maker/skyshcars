import { db, one } from './db';
export const AUTOMATION_PAUSE_KEY = 'ai_automation_paused';
export async function isAutomationPaused() {
  try {
    const row: any = await one('SELECT setting_value FROM business_settings WHERE setting_key=?', [AUTOMATION_PAUSE_KEY]);
    let v: any = row?.setting_value;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch {} }
    return v === true || v === 1 || v === '1' || v === 'true';
  } catch { return false; }
}
export async function setAutomationPaused(paused: boolean, actor: string) {
  await db().execute('INSERT INTO business_settings(setting_key,setting_value) VALUES(?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),updated_at=CURRENT_TIMESTAMP', [AUTOMATION_PAUSE_KEY, paused ? 'true' : 'false']);
  await db().execute('INSERT INTO audit_logs(actor,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)', [String(actor || 'admin').slice(0, 191), paused ? 'automation_paused' : 'automation_resumed', 'automation', '0', JSON.stringify({ value: paused })]).catch(() => null);
}
