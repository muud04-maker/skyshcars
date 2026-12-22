"use server";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { getAdminSession } from "../../../lib/admin";
import { db, one } from "../../../lib/db";
import { ensureSuite } from "../../../lib/sales-suite";
import { offerPrice, stages, reasons } from "../../../lib/ai-rules/suite";
import { simulate } from "../../../lib/ai-rules/suite-lab";
import { aiCarById, loadAiCars } from "../../../lib/ai-catalog";
import { carTitle } from "../../../lib/ai-rules/vehicle-answer";
import {
  getBusinessPolicy,
  shippingEstimateFor,
} from "../../../lib/business-policy";
import { createTrainingCorrection } from "../../../lib/ai-training";
function link(value: string) {
  if (!value) return "";
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.href.length > 500
  )
    throw Error();
  return url.href;
}
export async function save(f: FormData) {
  const admin = await getAdminSession();
  if (!admin || admin.role === "staff") redirect("/admin/login");
  const actor = admin.email;
  const field = (key: string) => String(f.get(key) || "").trim();
  const id = Number(field("id")),
    op = field("op"),
    v = Number(field("vehicle"));
  const usd = Number(field("usd"));
  let tab = "pipeline",
    message = "Saved";
  try {
    await ensureSuite();
    if (!Number.isSafeInteger(id) || id < 1) throw Error();
    if (op === "deal") {
      const stage = field("stage"),
        reason = stage === "Lost" ? field("reason") : "";
      if (
        !stages.includes(stage) ||
        (stage === "Lost" && !reasons.includes(reason)) ||
        !(await one("SELECT id FROM conversations WHERE id=?", [id]))
      )
        throw Error();
      await db().execute(
        "INSERT INTO sc_deals VALUES(?,?,?,?,?,NOW()) ON DUPLICATE KEY UPDATE stage=VALUES(stage),reason=VALUES(reason),note=VALUES(note),actor=VALUES(actor),changed=NOW()",
        [id, stage, reason, field("note").slice(0, 500), actor],
      );
    } else if (op === "quote") {
      tab = "quotes";
      const car = await aiCarById(v),
        days = Number(field("days"));
      if (
        !car?.price_usd ||
        ![1, 3, 7, 14].includes(days) ||
        !(await one(
          `SELECT c.id FROM conversations c LEFT JOIN customer_qualifications q ON q.customer_id=c.customer_id LEFT JOIN agent_work_customer_controls w ON w.customer_id=c.customer_id WHERE c.id=? AND c.archived_at IS NULL AND COALESCE(q.do_not_contact,0)=0 AND COALESCE(w.contact_state,'active')='active'`,
          [id],
        ))
      )
        throw Error();
      const price = offerPrice(car.price_usd, Number(field("discount")));
      const policy = await getBusinessPolicy();
      const details = {
        price,
        list: car.price_usd,
        title: carTitle(car),
        stock: car.stock_no,
        specs: [
          car.trim_name,
          car.transmission,
          car.fuel_type,
          car.steering,
          car.color,
          car.mileage_km != null ? car.mileage_km + " km" : "",
        ].filter(Boolean),
        shipping: shippingEstimateFor(policy, car.category),
        payment: policy.payment.policy,
      };
      await db().execute(
        "INSERT INTO sc_offers(token,conversation_id,vehicle_id,details,actor,expires) VALUES(?,?,?,?,?,DATE_ADD(NOW(),INTERVAL ? DAY))",
        [
          randomBytes(24).toString("hex"),
          id,
          v,
          JSON.stringify(details),
          actor,
          days,
        ],
      );
    } else if (op === "revoke") {
      tab = "quotes";
      await db().execute(
        "UPDATE sc_offers SET revoked=NOW() WHERE id=? AND revoked IS NULL",
        [id],
      );
    } else if (op === "spend" || op === "market") {
      tab = op === "spend" ? "ads" : "stock";
      if (!field("usd") || !Number.isFinite(usd) || usd < 0 || usd > 999999999)
        throw Error();
      if (op === "spend") {
        if (!(await one("SELECT id FROM ai_ad_campaigns WHERE id=?", [id]))) throw Error();
        await db().execute(
          "INSERT INTO sc_spend VALUES(?,?,?) ON DUPLICATE KEY UPDATE usd=VALUES(usd),actor=VALUES(actor)",
          [id, usd, actor],
        );
      }
      else {
        if (!usd || !field("source") || !(await aiCarById(id))) throw Error();
        await db().execute(
          "INSERT INTO sc_market(vehicle_id,source,usd) VALUES(?,?,?)",
          [id, link(field("source")), usd],
        );
      }
    } else if (op === "assets") {
      tab = "stock";
      if (!(await aiCarById(id))) throw Error();
      await db().execute(
        "INSERT INTO sc_assets VALUES(?,?,?) ON DUPLICATE KEY UPDATE video=VALUES(video),inspection=VALUES(inspection)",
        [id, link(field("video")), link(field("inspection"))],
      );
    } else if (op === "lab") {
      tab = "lab";
      const result = simulate(await loadAiCars(), await getBusinessPolicy());
      await db().execute("INSERT INTO sc_runs(actor,result) VALUES(?,?)", [
        actor,
        JSON.stringify(result),
      ]);
    } else if (op === "teach") {
      const msg = await one(
        `SELECT m.body ai_reply,m.conversation_id,(SELECT q.body FROM messages q WHERE q.conversation_id=m.conversation_id AND q.id<m.id AND q.sender='customer' ORDER BY q.id DESC LIMIT 1) question FROM messages m WHERE m.id=? AND m.sender='ai'`,
        [id],
      );
      if (!msg?.question) throw Error();
      await createTrainingCorrection(
        {
          ...msg,
          reason: field("reason"),
          correction: field("correction"),
          applies_to: "customer",
          evidence: "Message " + id,
        },
        actor,
      );
      message = "Submitted for training review";
    } else throw Error();
  } catch {
    message =
      "Could not save. Check inputs, current stock and database permissions.";
  }
  redirect(
    "/admin/sales-suite?tab=" + tab + "&notice=" + encodeURIComponent(message),
  );
}
