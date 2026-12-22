"use server";
import { redirect } from "next/navigation";
import { getAdminSession } from "../../../lib/admin";
import { db, one } from "../../../lib/db";
import { clearAiReply } from "../../../lib/conversation-state";
import { clearSupervisorWaitingForStaff } from "../../../lib/conversation-state";
import { agentEvent } from "../../../lib/agent-events";
import { createTrainingCorrection } from "../../../lib/ai-training";

function go(f: FormData, message: string): never {
  const q = new URLSearchParams({ tab: String(f.get("tab") || "overview"), notice: message.slice(0, 300) });
  redirect("/admin/conversation-quality?" + q.toString());
}
function n(v: any) { const x = Number(v); return Number.isSafeInteger(x) && x > 0 ? x : 0; }

export async function saveQuality(f: FormData) {
  const admin = await getAdminSession();
  if (!admin) redirect("/admin/login");
  if (admin.role === "staff") redirect("/admin");
  const actor = String(admin.email || "admin").slice(0, 191);
  const op = String(f.get("op") || "");
  const cid = n(f.get("conversation_id"));
  const iid = n(f.get("inbound_id"));
  const note = String(f.get("note") || "").trim().slice(0, 1000);
  try {
    if (op === "verdict" && cid) {
      const verdict = String(f.get("verdict") || "");
      if (!["correct", "incorrect", "resolved"].includes(verdict)) throw new Error("Invalid verdict");
      await db().execute("INSERT INTO sales_quality_verdicts(conversation_id,inbound_id,target,verdict,issue_type,note,actor) VALUES(?,?,?,?,?,?,?)",
        [cid, iid, "answer", verdict, String(f.get("issue_type") || "").slice(0, 64), note, actor]);
      go(f, "Quality verdict saved.");
    }
    if (op === "correct" && cid && iid) {
      const correction = String(f.get("correction") || "").trim().slice(0, 4000);
      const reason = String(f.get("reason") || "").trim().slice(0, 500);
      if (!correction || !reason) throw new Error("Correction and reason are required");
      const inbound = await one<any>("SELECT body FROM messages WHERE id=? AND conversation_id=?", [iid, cid]);
      const reply = await one<any>("SELECT body FROM messages WHERE conversation_id=? AND sender IN ('ai','human') AND direction='outbound' ORDER BY id DESC LIMIT 1", [cid]);
      if (!inbound) throw new Error("Inbound message not found");
      await createTrainingCorrection({ conversation_id: cid, question: String(inbound.body || "").slice(0, 4000), ai_reply: String(reply?.body || "[reply not stored]").slice(0, 4000),
        correction, reason, applies_to: "customer", evidence: "conversation-quality-inspector" }, actor);
      await db().execute("INSERT INTO sales_quality_verdicts(conversation_id,inbound_id,target,verdict,issue_type,note,actor) VALUES(?,?,?,?,?,?,?)",
        [cid, iid, "answer", "incorrect", "staff_correction", note || reason, actor]);
      go(f, "Correction submitted to AI Training for approval.");
    }
    if (op === "review_request" && cid) {
      const reviewer = String(f.get("reviewer") || "work") === "supervisor" ? "supervisor" : "work";
      await agentEvent(cid, null, "quality_review_requested", "requested", { inbound_id: iid || null, reviewer, note: note.slice(0, 500), actor });
      go(f, "Review request recorded for " + reviewer + ". It is not an automatic send.");
    }
    if (op === "escalate" && cid) {
      await db().execute("UPDATE conversations SET mode='human',takeover_by=?,takeover_at=NOW() WHERE id=?", [actor, cid]);
      await clearAiReply(cid).catch(() => {});
      await db().execute("INSERT INTO messages(conversation_id,sender,direction,message_type,body) VALUES(?,?,?,?,?)", [cid, "system", "outbound", "text", "Admin took over conversation."]);
      await agentEvent(cid, null, "quality_escalation", "human", { note: note.slice(0, 500), actor });
      go(f, "Conversation escalated to human mode.");
    }
    if (op === "hold_verdict" && cid) {
      const verdict = String(f.get("verdict") || "");
      if (!["necessary", "unnecessary"].includes(verdict)) throw new Error("Invalid hold verdict");
      await db().execute("INSERT INTO sales_quality_verdicts(conversation_id,inbound_id,target,verdict,issue_type,note,actor) VALUES(?,?,?,?,?,?,?)",
        [cid, 0, "hold", verdict, "hold_review", note, actor]);
      if (verdict === "unnecessary" && String(f.get("release") || "") === "1") {
        const st = await one<any>("SELECT s.answered_through_id, (SELECT COALESCE(MAX(id),0) FROM messages m WHERE m.conversation_id=s.conversation_id AND m.sender='customer' AND m.direction='inbound') latest_inbound FROM conversation_state s WHERE s.conversation_id=? AND s.paused_by='supervisor_wait'", [cid]);
        if (st && Number(st.answered_through_id || 0) >= Number(st.latest_inbound || 0)) {
          await clearAiReply(cid).catch(() => {});
          await clearSupervisorWaitingForStaff(cid);
          await agentEvent(cid, null, "quality_hold_released", "unnecessary", { actor, note: note.slice(0, 500) });
          go(f, "Unnecessary hold recorded and released without sending a historical reply.");
        }
        go(f, "Verdict recorded, but hold NOT released because this conversation still has an unanswered customer message; staff review is required.");
      }
      go(f, "Hold verdict recorded.");
    }
    throw new Error("Unknown quality action");
  } catch (e: any) {
    if (e?.digest?.startsWith?.("NEXT_REDIRECT")) throw e;
    go(f, "Could not save quality action: " + String(e?.message || e).slice(0, 200));
  }
}
