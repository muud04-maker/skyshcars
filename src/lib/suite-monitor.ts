import { db, one } from "./db";
import { ensureSuite } from "./sales-suite";
import { reportSettings } from "./ai-rules/suite";
import { ownerTemplate } from "./meta";
export async function tick(worker: string) {
  await ensureSuite();
  await db().execute(
    "INSERT INTO sc_ticks(worker,seen) VALUES(?,NOW()) ON DUPLICATE KEY UPDATE seen=NOW()",
    [worker],
  );
  if (worker !== "automation") return;
  const settings = reportSettings(process.env, new Date());
  if (!settings) return;
  const pause = await one(
    "SELECT setting_value FROM business_settings WHERE setting_key='ai_automation_paused'",
  );
  if (
    pause &&
    !["0", "false", '"0"', '"false"'].includes(String(pause.setting_value))
  )
    return;
  const x =
    await one(`SELECT (SELECT COUNT(*) FROM conversations WHERE last_message_at>=NOW()-INTERVAL 1 DAY) chats,
 (SELECT COUNT(*) FROM sc_offers WHERE created>=NOW()-INTERVAL 1 DAY AND revoked IS NULL) quotes,
 (SELECT COUNT(*) FROM sc_offers WHERE accepted>=NOW()-INTERVAL 1 DAY AND revoked IS NULL) interested,
 (SELECT COUNT(*) FROM conversation_state WHERE pending_ai_reply_at<NOW()-INTERVAL 1 MINUTE) overdue,
 (SELECT COUNT(*) FROM sc_deals WHERE changed>=NOW()-INTERVAL 1 DAY AND stage='Won') won`);
  const [lock]: any = await db().execute(
    "INSERT IGNORE INTO sc_reports(report_day,state) VALUES(?,'claimed')",
    [settings.day],
  );
  if (!lock.affectedRows) return;
  const summary =
    "Last 24h · " +
    x.chats +
    " active chats, " +
    x.quotes +
    " quotes, " +
    x.interested +
    " acceptances, " +
    x.won +
    " won records updated, " +
    x.overdue +
    " currently overdue.";
  const state = await ownerTemplate(
    settings.to,
    settings.name,
    settings.language,
    summary,
  ).then(
    () => "acknowledged",
    () => "check delivery",
  );
  await db().execute("UPDATE sc_reports SET state=? WHERE report_day=?", [
    state,
    settings.day,
  ]);
}
