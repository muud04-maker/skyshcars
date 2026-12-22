import { ensureCustomerQualificationSchema } from "./customer-qualification";
import { ensureAgentControl } from "./agent-control";
import { db, rows, one } from "./db";
import { assess } from "./ai-rules/suite";
import { ensureConversationState } from "./conversation-state";
import { ensureReferralSchema } from "./referrals";
import { ensureAdCampaignSchema } from "./ad-campaigns";
import { ensureAgentEvents } from "./agent-events";
import { aiCarById } from "./ai-catalog";
let ready: Promise<void> | undefined;
export function ensureSuite() {
  return (ready ??= (async () => {
    for (const definition of [
      "sc_ticks(worker VARCHAR(30) PRIMARY KEY,seen DATETIME)",
      "sc_reports(report_day DATE PRIMARY KEY,state VARCHAR(30))",
      "sc_deals(conversation_id BIGINT PRIMARY KEY,stage VARCHAR(32),reason VARCHAR(48),note VARCHAR(500),actor VARCHAR(191),changed TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)",
      "sc_offers(id BIGINT AUTO_INCREMENT PRIMARY KEY,token CHAR(48) CHARACTER SET ascii COLLATE ascii_bin UNIQUE,conversation_id BIGINT,vehicle_id BIGINT,details MEDIUMTEXT,actor VARCHAR(191),created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,expires DATETIME,accepted DATETIME NULL,revoked DATETIME NULL,INDEX(conversation_id))",
      "sc_spend(campaign_id BIGINT PRIMARY KEY,usd DECIMAL(12,2),actor VARCHAR(191))",
      "sc_market(id BIGINT AUTO_INCREMENT PRIMARY KEY,vehicle_id BIGINT,source VARCHAR(500),usd DECIMAL(12,2),created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX(vehicle_id))",
      "sc_assets(vehicle_id BIGINT PRIMARY KEY,video VARCHAR(500),inspection VARCHAR(500))",
      "sc_runs(id BIGINT AUTO_INCREMENT PRIMARY KEY,created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,actor VARCHAR(191),result MEDIUMTEXT)",
    ])
      await db().execute(
        "CREATE TABLE IF NOT EXISTS " +
          definition +
          " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
      );
  })().catch((e) => {
    ready = undefined;
    throw e;
  }));
}
export async function desk() {
  await Promise.all([
    ensureSuite(),
    ensureCustomerQualificationSchema(),
    ensureAgentControl(),
    ensureConversationState(),
    ensureReferralSchema(),
    ensureAdCampaignSchema(),
    ensureAgentEvents(),
  ]);
  const list =
    await rows(`SELECT c.id,c.channel,c.last_message_at,u.full_name,u.country,cq.do_not_contact,cq.score history_score,wc.contact_state,s.current_vehicle_id vehicle,s.needs_staff,s.pending_ai_reply_at,d.stage,d.reason,d.note,d.actor,
 (SELECT m.body FROM messages m WHERE m.conversation_id=c.id AND m.sender='customer' ORDER BY m.id DESC LIMIT 1) question,
 (SELECT m.body FROM messages m WHERE m.conversation_id=c.id AND m.sender='ai' ORDER BY m.id DESC LIMIT 1) reply,
 (SELECT MAX(m.id) FROM messages m WHERE m.conversation_id=c.id AND m.sender='ai') rid,
 (SELECT r.source_id FROM chat_referrals r WHERE r.conversation_id=c.id AND r.source_id IS NOT NULL ORDER BY r.id DESC LIMIT 1) source_id,
 (SELECT COUNT(*) FROM sc_offers o WHERE o.conversation_id=c.id AND o.revoked IS NULL) offers
 FROM conversations c JOIN customers u ON u.id=c.customer_id LEFT JOIN customer_qualifications cq ON cq.customer_id=c.customer_id LEFT JOIN agent_work_customer_controls wc ON wc.customer_id=c.customer_id LEFT JOIN conversation_state s ON s.conversation_id=c.id LEFT JOIN sc_deals d ON d.conversation_id=c.id
 WHERE c.archived_at IS NULL ORDER BY c.last_message_at DESC LIMIT 1000`);
  return list
    .map((x) => {
      const a = assess(x.question || "", x.reply || "", !!x.vehicle);
      if (
        x.do_not_contact ||
        (x.contact_state && x.contact_state !== "active")
      ) {
        a.stop = true;
        a.next = "Contact restricted";
        a.score = 0;
      }
      return {
        ...x,
        ...a,
        stage: x.stage || (x.offers ? "Quoted" : a.stage),
        suggested: a.stage,
      };
    })
    .sort((a, b) => b.score - a.score);
}
export async function offer(token: string) {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  const o = await one(
    "SELECT *,expires>NOW() valid FROM sc_offers WHERE token=? AND revoked IS NULL",
    [token],
  );
  if (!o) return null;
  const data = JSON.parse(o.details);
  const car = await aiCarById(o.vehicle_id);
  return {
    ...o,
    data,
    active: !!(
      o.valid &&
      car &&
      car.stock_no === data.stock &&
      car.price_usd === data.list
    ),
  };
}
export async function asset(id: number) {
  return one("SELECT video,inspection FROM sc_assets WHERE vehicle_id=?", [
    id,
  ]).catch(() => null);
}
