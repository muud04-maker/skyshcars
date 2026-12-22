import { redirect } from "next/navigation";
import { getAdminSession } from "../../../lib/admin";
import { one, rows } from "../../../lib/db";
import { ensureTurns } from "../../../lib/turn-oversight";
import AdminShell from "../_components/AdminShell";
import "../sales-suite/suite.css";
import "./quality.css";
import { saveQuality } from "./actions";

export const dynamic = "force-dynamic";

const TABS = {
  overview: "Quality overview",
  inspector: "Conversation inspector",
  consultations: "Agent consultations",
  corrections: "Mistakes & corrections",
  holds: "Supervisor holds",
  human: "Human assistance",
  performance: "Response performance",
  engagement: "Customer engagement",
};
const RANGES = { today: "Today", yesterday: "Yesterday", "7d": "Last 7 days", "30d": "Last 30 days", custom: "Custom range" };

function str(v: any) { return typeof v === "string" ? v : ""; }
function dt(v: any) { if (!v) return "—"; const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : d.toISOString().replace("T", " ").slice(0, 19) + " UTC"; }
function json(v: any) { try { return typeof v === "string" ? JSON.parse(v) : (v || {}); } catch { return {}; } }
function pct(n: number, d: number) { return d ? Math.round((n / d) * 1000) / 10 + "%" : "—"; }
function pctl(a: number[], p: number) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; }
function mean(a: number[]) { return a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null; }
function rangeOf(p: any) {
  const now = Date.now();
  let range = Object.hasOwn(RANGES, p.range) ? p.range : "7d";
  let from = new Date(now - 7 * 86400000); let to = new Date(now + 60000);
  if (range === "today") { from = new Date(now); from.setUTCHours(0, 0, 0, 0); }
  if (range === "yesterday") { to = new Date(now); to.setUTCHours(0, 0, 0, 0); from = new Date(to.getTime() - 86400000); }
  if (range === "30d") from = new Date(now - 30 * 86400000);
  if (range === "custom") {
    const a = Date.parse(str(p.from) + "T00:00:00Z"); const b = Date.parse(str(p.to) + "T00:00:00Z");
    if (Number.isFinite(a) && Number.isFinite(b) && a <= b) { from = new Date(a); to = new Date(b + 86400000); }
    else { range = "7d"; from = new Date(now - 7 * 86400000); }
  }
  const sql = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
  return { range, fromS: sql(from), toS: sql(to), from: from.toISOString().slice(0, 10), to: new Date(to.getTime() - 1000).toISOString().slice(0, 10) };
}
function qs(o: Record<string, string | number | undefined | null>) {
  const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && String(v) !== "") p.set(k, String(v)); return p.toString();
}
function holdClass(reason: string) {
  const r = String(reason || "").toLowerCase();
  if (/unsupported message|media could not be read|could not read|unreadable|reaction needs a look|edit needs a look/.test(r)) return "Unreadable media / missing info";
  if (/supervisor fallback|provider or independent verification is unavailable/.test(r)) return "Provider fallback (stale check needed)";
  if (/installment|financing|payment|deposit/.test(r)) return "Human financial decision";
  if (/review required before sending/.test(r)) return "Review correction requested";
  return "Other — staff classification needed";
}

export default async function Page({ searchParams }: { searchParams: Promise<any> }) {
  const admin = await getAdminSession();
  if (!admin) redirect("/admin/login");
  if (admin.role === "staff") redirect("/admin");
  await ensureTurns();
  const p = await searchParams;
  const tab = Object.hasOwn(TABS, p.tab) ? String(p.tab) : "overview";
  const rr = rangeOf(p);
  const base = { range: rr.range, from: rr.from, to: rr.to };
  const hrefTab = (t: string, extra: Record<string, any> = {}) => "?" + qs({ ...base, ...extra, tab: t });
  const err: string[] = [];

  async function safe<T>(promise: Promise<T>, fallback: T): Promise<T> { try { return await promise; } catch { err.push("One quality query failed; partial data shown."); return fallback; } }

  let content: any = null;
  let extraNav: any = null;

  if (tab === "overview") {
    const [ev, dm, mc, ca, co, ds, va, wr, direct, du, human, hold, custReplies, repeatedQ] = await Promise.all([
      safe(rows<any>("SELECT event_type,status,COUNT(*) n FROM ai_agent_events WHERE created_at>=? AND created_at<? GROUP BY event_type,status", [rr.fromS, rr.toS]), []),
      safe(rows<any>("SELECT JSON_UNQUOTE(JSON_EXTRACT(details,'$.work')) w,JSON_UNQUOTE(JSON_EXTRACT(details,'$.supervisor')) s,COUNT(*) n FROM ai_agent_events WHERE event_type='draft_decision' AND created_at>=? AND created_at<? GROUP BY w,s", [rr.fromS, rr.toS]), []),
      safe(one<any>("SELECT SUM(sender='customer' AND direction='inbound') questions,COUNT(DISTINCT CASE WHEN sender='customer' AND direction='inbound' THEN conversation_id END) chats,SUM(sender='ai' AND direction='outbound') ai FROM messages WHERE created_at>=? AND created_at<?", [rr.fromS, rr.toS]), {}),
      safe(rows<any>("SELECT role,status,COUNT(*) n FROM sales_consultations WHERE created_at>=? AND created_at<? GROUP BY role,status", [rr.fromS, rr.toS]), []),
      safe(rows<any>("SELECT reviewer,outcome,COUNT(*) n FROM sales_corrections WHERE created_at>=? AND created_at<? GROUP BY reviewer,outcome", [rr.fromS, rr.toS]), []),
      safe(rows<any>("SELECT status,COUNT(*) n FROM sales_dispatch WHERE updated_at>=? AND updated_at<? GROUP BY status", [rr.fromS, rr.toS]), []),
      safe(rows<any>("SELECT target,verdict,COUNT(*) n FROM sales_quality_verdicts WHERE created_at>=? AND created_at<? GROUP BY target,verdict", [rr.fromS, rr.toS]), []),
      safe(rows<any>("SELECT d.conversation_id,d.inbound_id,d.updated_at,m.created_at inbound_at,TIMESTAMPDIFF(SECOND,m.created_at,d.updated_at) wait_sec FROM sales_dispatch d LEFT JOIN messages m ON m.id=d.inbound_id WHERE d.status='accepted' AND d.updated_at>=? AND d.updated_at<? ORDER BY d.updated_at DESC LIMIT 2000", [rr.fromS, rr.toS]), []),
      safe(one<any>("SELECT COUNT(*) n FROM sales_dispatch d WHERE d.status='accepted' AND d.updated_at>=? AND d.updated_at<? AND NOT EXISTS(SELECT 1 FROM sales_consultations x WHERE x.conversation_id=d.conversation_id AND x.inbound_id=d.inbound_id)", [rr.fromS, rr.toS]), {}),
      safe(one<any>("SELECT COUNT(*) n FROM (SELECT conversation_id,inbound_id,COUNT(*) c FROM sales_dispatch GROUP BY conversation_id,inbound_id HAVING c>1) x", []), {}),
      safe(one<any>("SELECT COUNT(DISTINCT e.conversation_id) n FROM ai_agent_events e WHERE e.event_type='staff_echo' AND e.created_at>=? AND e.created_at<?", [rr.fromS, rr.toS]), {}),
      safe(one<any>("SELECT COUNT(*) n FROM conversation_state WHERE paused_by='supervisor_wait'", []), {}),
      safe(one<any>("SELECT COUNT(DISTINCT d.conversation_id) n FROM sales_dispatch d WHERE d.status='accepted' AND d.updated_at>=? AND d.updated_at<? AND EXISTS(SELECT 1 FROM messages m WHERE m.conversation_id=d.conversation_id AND m.sender='customer' AND m.direction='inbound' AND m.created_at>d.updated_at)", [rr.fromS, rr.toS]), {}),
      safe(one<any>("SELECT COUNT(*) n FROM (SELECT conversation_id,LOWER(TRIM(body)) b,COUNT(*) c FROM messages WHERE sender='customer' AND direction='inbound' AND created_at>=? AND created_at<? AND body IS NOT NULL AND CHAR_LENGTH(body)>5 GROUP BY conversation_id,b HAVING c>1) x", [rr.fromS, rr.toS]), {}),
    ]);
    const cnt = (type: string, status?: string) => Number(ev.filter((x: any) => x.event_type === type && (status === undefined || x.status === status)).reduce((s: number, x: any) => s + Number(x.n), 0));
    const caNum = (role: string) => Number(ca.filter((x: any) => x.role === role).reduce((s: number, x: any) => s + Number(x.n), 0));
    const caSt = (statuses: string[]) => Number(ca.filter((x: any) => statuses.includes(x.status)).reduce((s: number, x: any) => s + Number(x.n), 0));
    const ccount = (reviewer: string, outcome: string) => Number(co.filter((x: any) => x.reviewer === reviewer && x.outcome === outcome).reduce((s: number, x: any) => s + Number(x.n), 0));
    const vcount = (target: string, verdict: string) => Number(va.filter((x: any) => x.target === target && x.verdict === verdict).reduce((s: number, x: any) => s + Number(x.n), 0));
    const dcount = (status: string) => Number(ds.filter((x: any) => x.status === status).reduce((s: number, x: any) => s + Number(x.n), 0));
    const attempts = ccount("work", "accepted") + ccount("work", "rejected") + ccount("supervisor", "accepted") + ccount("supervisor", "rejected") + ccount("work", "capped") + ccount("supervisor", "capped");
    const accepted = ccount("work", "accepted") + ccount("supervisor", "accepted");
    const waits = wr.map((x: any) => Number(x.wait_sec)).filter((x: number) => Number.isFinite(x));
    const extras = waits.filter((x: number) => x >= 60).map((x: number) => x - 60);
    const aiDeclaredDirect = Number(dm.filter((x: any) => x.w === "not_required" && x.s === "not_required").reduce((s: number, x: any) => s + Number(x.n), 0));
    const tiles: [string, any][] = [
      ["Customer conversations", Number(mc.chats || 0)], ["Customer questions", Number(mc.questions || 0)], ["AI responses", Number(mc.ai || 0)],
      ["Direct Sales answers (accepted, no consultation record)", Number(direct.n || 0)], ["Direct clean draft decisions", aiDeclaredDirect],
      ["Work Agent consultations", caNum("work")], ["Supervisor AI consultations", caNum("supervisor")],
      ["Successful internal resolutions (accepted corrections)", accepted], ["Mistakes detected before sending (blocked turns)", cnt("draft_blocked")],
      ["Mistakes prevented (accepted corrections)", accepted], ["Confirmed incorrect answers (staff verdicts)", vcount("answer", "incorrect")],
      ["Work Agent corrections", ccount("work", "accepted")], ["Supervisor corrections", ccount("supervisor", "accepted")],
      ["Automatic correction success rate", pct(accepted, attempts)], ["Unnecessary Supervisor holds (staff-marked)", vcount("hold", "unnecessary")],
      ["Necessary Supervisor holds (staff-marked)", vcount("hold", "necessary")], ["Open Supervisor holds (all ages, current)", Number(hold.n || 0)],
      ["Conversations requiring human assistance (staff echoes)", Number(human.n || 0)], ["Answered without model consultation", Number(direct.n || 0)],
      ["Review required but unavailable / skipped", caSt(["unavailable", "skipped_limit", "failed"])],
      ["Average wait to accepted reply (s)", mean(waits) ?? "—"], ["Average extra beyond 60s (s)", extras.length ? mean(extras) : "—"],
      ["Median extra beyond 60s (s)", extras.length ? pctl(extras, 50) : "—"], ["P95 extra beyond 60s (s)", extras.length ? pctl(extras, 95) : "—"],
      ["Duplicate dispatch rows (PK demonstrates 0)", Number(du.n || 0)], ["Failed dispatches", dcount("rejected") + dcount("delivery_failed")],
      ["Uncertain deliveries", dcount("uncertain")], ["Customer replies after an AI answer", Number(custReplies.n || 0)], ["Repeated customer questions (same chat, same text)", Number(repeatedQ.n || 0)],
    ];
    content = (<>
      <div className="tiles">{tiles.map(([k, n]) => <article key={k}><small>{k}</small><h2>{n}</h2></article>)}</div>
      <article><h3>How these numbers are defined</h3>
        <p>Date range: <b>{dt(rr.fromS)} to {dt(rr.toS)}</b>. Conversation counts use customer inbound messages in this range. “Direct Sales answers” are accepted dispatches with no sales_consultations record; only turns recorded after this quality upgrade carry definitive not-required decisions. Counts before that are “not recorded”, not assumed zero.</p>
        <p>“Additional latency beyond the intentional 60s” uses sold dispatch timestamps minus the inbound message time (only accepted dispatches ≥60s). Explicit admin “AI Reply Now” turns can be faster and are included in the raw average — not proof of automatic delay.</p>
        <p>Corrections success = accepted / all work+supervisor correction attempts (including rejected). A blocked draft is counted separately from a corrected draft. Confirmed incorrect answers require an administrator verdict in the inspector. Confidence scores are triage hints, not probabilities.</p>
        <p>Repeated questions = same conversation with an identical trimmed customer message (length &gt;5) at least twice. Customer reply after AI answer and stopped-responding require a window: stopped only counts accepted answers older than 24h.</p>
      </article>
      <article><h3>Draft decision mix (this range)</h3><p>{dm.length ? dm.map((x: any) => (x.w || "none") + " / " + (x.s || "none") + ": " + x.n).join(" · ") : "No recorded decisions in this range."}</p></article>
    </>);
  }

  if (tab === "inspector") {
    const f = { customer: str(p.customer), country: str(p.country), vehicle: str(p.vehicle), agent: str(p.agent), status: str(p.status), mistake: str(p.mistake) };
    const args: any[] = [rr.fromS, rr.toS]; let where = "c.last_message_at>=? AND c.last_message_at<?";
    if (f.country) { where += " AND cu.country=?"; args.push(f.country); }
    if (f.vehicle) { where += " AND s.current_vehicle_id=?"; args.push(Number(f.vehicle) || 0); }
    if (f.customer) { where += " AND (CAST(c.id AS CHAR)=? OR cu.full_name LIKE ? OR cu.country LIKE ?)"; args.push(f.customer, "%" + f.customer + "%", "%" + f.customer + "%"); }
    if (f.agent) { where += " AND EXISTS(SELECT 1 FROM sales_consultations sc WHERE sc.conversation_id=c.id AND sc.role=?)"; args.push(f.agent); }
    if (f.status === "held") where += " AND s.paused_by='supervisor_wait'";
    if (f.status === "human") where += " AND c.mode='human'";
    if (f.status === "pending") where += " AND s.pending_ai_reply_at IS NOT NULL";
    if (f.status === "answered") where += " AND EXISTS(SELECT 1 FROM sales_dispatch sd WHERE sd.conversation_id=c.id AND sd.status='accepted' AND sd.updated_at>=? AND sd.updated_at<?)";
    if (f.mistake) { where += " AND EXISTS(SELECT 1 FROM ai_agent_events ee WHERE ee.conversation_id=c.id AND ee.created_at>=? AND ee.created_at<? AND (ee.event_type LIKE ? OR ee.details LIKE ?))"; args.push(rr.fromS, rr.toS, "%" + f.mistake + "%", "%" + f.mistake + "%"); }
    const recent = await safe(rows<any>("SELECT c.id,c.channel,cu.full_name,cu.country,c.mode,c.last_message_at,s.current_vehicle_id,s.paused_by,s.pending_ai_reply_at FROM conversations c LEFT JOIN customers cu ON cu.id=c.customer_id LEFT JOIN conversation_state s ON s.conversation_id=c.id WHERE " + where + " ORDER BY c.last_message_at DESC LIMIT 60", args), []);
    const cid = Number(p.c) || Number(recent[0]?.id) || 0;
    const sel = cid ? await safe(one<any>("SELECT c.id,c.channel,c.mode,c.customer_id,c.last_message_at,c.archived_at,cu.full_name,cu.country,cu.preferred_language,s.current_vehicle_id,s.slots,s.paused_by,s.needs_staff,s.needs_staff_reason,s.pending_ai_reply_at,s.pending_generation,s.answered_through_id FROM conversations c LEFT JOIN customers cu ON cu.id=c.customer_id LEFT JOIN conversation_state s ON s.conversation_id=c.id WHERE c.id=?", [cid]), null) : null;
    const msgs = cid ? await safe(rows<any>("SELECT id,sender,direction,created_at,body,message_type,delivery_status,delivery_status_updated_at,external_message_id FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 80", [cid]), []) : [];
    const evs = cid ? await safe(rows<any>("SELECT id,event_type,status,created_at,details FROM ai_agent_events WHERE conversation_id=? ORDER BY id DESC LIMIT 250", [cid]), []) : [];
    const dsp = cid ? await safe(rows<any>("SELECT * FROM sales_dispatch WHERE conversation_id=? ORDER BY inbound_id DESC LIMIT 30", [cid]), []) : [];
    const cors = cid ? await safe(rows<any>("SELECT * FROM sales_corrections WHERE conversation_id=? ORDER BY id DESC LIMIT 100", [cid]), []) : [];
    const rvs = cid ? await safe(rows<any>("SELECT * FROM sales_turn_reviews WHERE conversation_id=? ORDER BY inbound_id DESC LIMIT 30", [cid]), []) : [];
    const vehicle = sel?.current_vehicle_id ? await safe(one<any>("SELECT id,stock_no,model_year,brand,model,price_usd,status FROM vehicles WHERE id=?", [sel.current_vehicle_id]), null) : null;
    const evByLast: any = {}; const qaByMsg: any = {};
    for (const e of evs) { const d = json(e.details); if (d.last) (evByLast[Number(d.last)] ||= []).push(e); if (d.message_id) (qaByMsg[Number(d.message_id)] ||= []).push(e); }
    const dispByIn: any = Object.fromEntries(dsp.map((x: any) => [Number(x.inbound_id), x]));
    const corByIn: any = {}; for (const c of cors) (corByIn[Number(c.inbound_id)] ||= []).push(c);
    const revByIn: any = Object.fromEntries(rvs.map((x: any) => [Number(x.inbound_id), x]));
    const inbound = [...msgs].filter((m: any) => m.sender === 'customer' && m.direction === 'inbound').slice(0, 12);
    const aiByTime = [...msgs].sort((a: any, b: any) => a.id - b.id);
    content = (<>
      <article><h3>Conversation inspector</h3>
        <p>Pick a conversation. Filters below apply to the recent list only. Historical drafts may be unavailable where earlier production code discarded them; that is shown as unavailable, not guessed.</p>
        <form method="get"><input type="hidden" name="tab" value="inspector"/><input type="hidden" name="range" value={rr.range}/><input type="hidden" name="from" value={rr.from}/><input type="hidden" name="to" value={rr.to}/>
          <input name="customer" placeholder="Conversation id or customer" defaultValue={f.customer}/><input name="country" placeholder="Country" defaultValue={f.country}/>
          <input name="vehicle" placeholder="Vehicle id" defaultValue={f.vehicle}/>
          <select name="agent" defaultValue={f.agent}><option value="">Any agent</option><option value="work">Work consulted</option><option value="supervisor">Supervisor consulted</option></select>
          <select name="status" defaultValue={f.status}><option value="">Any state</option><option value="held">Supervisor held</option><option value="human">Human mode</option><option value="pending">Pending</option><option value="answered">Accepted dispatch in range</option></select>
          <input name="mistake" placeholder="Mistake/event keyword" defaultValue={f.mistake}/><button>Apply filters</button></form>
        <p><b>{recent.length}</b> matching conversations (limit 60).</p>
        <details><summary>Conversation list</summary><ul>{recent.map((x: any) => <li key={x.id}><a href={hrefTab("inspector", { ...f, c: x.id })}>#{x.id} {x.full_name || "Customer"} — {x.country || "country?"} — {x.mode} {x.paused_by === "supervisor_wait" ? " · HELD" : ""}</a> — {dt(x.last_message_at)}</li>)}</ul></details>
      </article>
      {sel ? <>
        <article><h3>#{sel.id} · {sel.full_name || "Customer"} · {sel.country || "unknown country"}</h3>
          <p>Channel {sel.channel} · mode {sel.mode} · archived {sel.archived_at ? "yes" : "no"} · language {sel.preferred_language || "—"} · last message {dt(sel.last_message_at)}</p>
          <p>Current vehicle: {vehicle ? "#" + vehicle.id + " · " + vehicle.stock_no + " · " + [vehicle.model_year, vehicle.brand, vehicle.model].filter(Boolean).join(" ") + " · USD " + Number(vehicle.price_usd).toLocaleString("en-US") + " · " + vehicle.status : sel.current_vehicle_id ? "#" + sel.current_vehicle_id : "none"} · advertised context: {JSON.stringify(json(sel.slots).referral_hint || null).slice(0,200)}</p>
          <p>Supervisor hold: <b>{sel.paused_by === "supervisor_wait" ? "HELD" : "not held"}</b> · needs staff {sel.needs_staff || 0} · reason {sel.needs_staff_reason || "—"} · pending {sel.pending_ai_reply_at ? dt(sel.pending_ai_reply_at) : "none"}</p>
        </article>
        <article><h3>Chronological message timeline (latest 80)</h3><div className="qctimeline">{[...msgs].reverse().map((m: any) => <div key={m.id} className={"qcmsg " + m.sender}><b>#{m.id} {m.sender} {m.direction}</b> <small>{dt(m.created_at)} · {m.message_type || "text"} · {m.delivery_status || "no delivery field"}</small><p>{String(m.body || "")}</p></div>)}</div></article>
        <article><h3>Turns & quality evidence</h3>
          {inbound.length ? inbound.map((m: any) => { const rel = evByLast[Number(m.id)] || []; const disp = dispByIn[Number(m.id)]; const cor = corByIn[Number(m.id)] || []; const rv = revByIn[Number(m.id)]; const qa = qaByMsg[Number(m.id)] || []; const dd = [...rel].reverse().find((e: any) => e.event_type === "draft_decision") || rel.find((e: any) => e.event_type === "draft_decision"); const ddj = dd ? json(dd.details) : null; const prep = [...rel].reverse().find((e: any) => e.event_type === "draft_checked" || e.event_type === "draft_prepared"); const prepj = prep ? json(prep.details) : null; const draft = rv ? json(rv.draft) : null; const nextCust = aiByTime.find((x: any) => x.id > (Number(disp?.inbound_id) || 0) && x.sender === 'customer');
            const wait = disp && disp.updated_at ? Math.round((new Date(disp.updated_at).getTime() - new Date(m.created_at).getTime()) / 1000) : null;
            return <div key={m.id} className="qcTurn"><h4>Inbound #{m.id} · {dt(m.created_at)}</h4><p><b>Customer:</b> {String(m.body || "").slice(0,1600)}</p>
              <p><b>Identified vehicle:</b> {vehicle ? vehicle.stock_no + " " + [vehicle.model_year, vehicle.brand, vehicle.model].join(" ") + " · USD " + Number(vehicle.price_usd) : "unavailable"} · <b>Ad context:</b> {ddj?.advertisement_context || "—"}</p>
              {ddj ? <p><b>Detected uncertainty / confidence:</b> {ddj.confidence ?? "—"} · {Array.isArray(ddj.reasons) ? ddj.reasons.join(" · ") : ddj.reasons || "—"}</p> : <p><b>Detected uncertainty:</b> not recorded for this historical turn</p>}
              <p><b>Consulted:</b> Work {ddj?.work || "not recorded"} · Supervisor {ddj?.supervisor || "not recorded"}</p>
              {rel.length ? <details><summary>Reviewer event evidence ({rel.length})</summary><ul>{rel.map((e: any) => <li key={e.id}><small>{dt(e.created_at)} · {e.event_type} · {e.status}</small> — {String(e.details || "").slice(0,1000)}</li>)}</ul></details> : <p>The historical reviewer evidence is unavailable (recorded before this upgrade).</p>}
              <p><b>Sales draft stored:</b> {draft?.text ? String(draft.text).slice(0,1600) : prepj?.text ? String(prepj.text).slice(0,1600) : "unavailable for this historical turn"}</p>
              {prepj?.issues?.length ? <p><b>Detected mistakes:</b> {prepj.issues.join(", ")}</p> : null}
              {cor.length ? <details open><summary>Correction attempts ({cor.length}, max 2)</summary><ul>{cor.map((c: any) => <li key={c.id}>Attempt {c.attempt} · {c.reviewer} · {c.outcome} · {c.issue_type || "—"}<br/><span className="muted">before: {String(c.before_text || "").slice(0,500)}<br/>after: {String(c.after_text || "").slice(0,500)}</span></li>)}</ul></details> : <p>No correction attempt recorded.</p>}
              <p><b>Final delivery:</b> {disp ? disp.status + " · " + dt(disp.updated_at) + " · external " + (disp.external_id || "—") : "no dispatch record"} · <b>Wait:</b> {wait === null ? "—" : wait + " s (60 s + " + Math.max(0, wait - 60) + " s)"}</p>
              {qa.length ? <p><b>Post-delivery quality:</b> {qa.map((e: any) => e.event_type + "/" + e.status + " " + String(e.details || "").slice(0,600)).join(" · ")}</p> : null}
              <p><b>Customer next response:</b> {nextCust ? "#" + nextCust.id + " " + String(nextCust.body || "").slice(0,300) : "none in stored transcript"}</p>
              <p><b>Human intervention:</b> {sel.mode === "human" ? "human mode" : sel.paused_by === "staff" ? "staff pause" : "none recorded"}</p>
              <p><b>Escalation:</b> {sel.needs_staff_reason || "—"}</p>
              <form method="get"><input type="hidden" name="tab" value="inspector"/><input type="hidden" name="c" value={cid}/><input type="hidden" name="range" value={rr.range}/><input type="hidden" name="from" value={rr.from}/><input type="hidden" name="to" value={rr.to}/>
                <a href={hrefTab("inspector", { c: cid })}>View full conversation</a></form>
              <details><summary>Administrator quality controls for this turn</summary>
                <form action={saveQuality}><input type="hidden" name="op" value="verdict"/><input type="hidden" name="conversation_id" value={cid}/><input type="hidden" name="inbound_id" value={m.id}/><input type="hidden" name="tab" value="inspector"/>
                  <select name="verdict"><option value="correct">Mark answer correct</option><option value="incorrect">Mark answer incorrect</option><option value="resolved">Mark issue resolved</option></select>
                  <input name="issue_type" placeholder="issue type (year, price, hold...)"/><input name="note" placeholder="evidence / note" required/><button>Save verdict</button></form>
                <form action={saveQuality}><input type="hidden" name="op" value="correct"/><input type="hidden" name="conversation_id" value={cid}/><input type="hidden" name="inbound_id" value={m.id}/><input type="hidden" name="tab" value="inspector"/>
                  <input name="reason" placeholder="correction reason" required/><textarea name="correction" placeholder="Correct answer / lesson text" required/><button>Correct this answer / submit training lesson</button></form>
                <form action={saveQuality}><input type="hidden" name="op" value="review_request"/><input type="hidden" name="conversation_id" value={cid}/><input type="hidden" name="inbound_id" value={m.id}/><input type="hidden" name="tab" value="inspector"/>
                  <select name="reviewer"><option value="work">Request Work Agent review</option><option value="supervisor">Request Supervisor review</option></select><input name="note" placeholder="what should be reviewed?" required/><button>Record review request</button></form>
                <form action={saveQuality}><input type="hidden" name="op" value="escalate"/><input type="hidden" name="conversation_id" value={cid}/><input type="hidden" name="tab" value="inspector"/><input name="note" placeholder="reason" required/><button>Escalate to human / take over</button></form>
              </details>
            </div>; }) : <p>No customer inbound turns found.</p>}
        </article>
      </> : <p>No conversation found.</p>}
    </>);
  }

  if (tab === "consultations") {
    const cs = await safe(rows<any>("SELECT * FROM sales_consultations WHERE created_at>=? AND created_at<? ORDER BY id DESC LIMIT 200", [rr.fromS, rr.toS]), []);
    content = (<>
      <article><h3>Agent consultations (structured internal requests)</h3><p>These are concise stored decision records, not hidden reasoning. Reviewer “not required” decisions appear in the Inspector/draft_decision evidence; this list only contains real consultation calls. Limit 200 newest in range.</p>
        <p>Work calls: {cs.filter((x: any) => x.role === "work").length} · Supervisor calls: {cs.filter((x: any) => x.role === "supervisor").length} · completed: {cs.filter((x: any) => x.status === "completed").length} · unavailable/skipped/failed: {cs.filter((x: any) => x.status !== "completed").length}</p></article>
      {cs.length ? <article><table><thead><tr><th>When</th><th>Conversation / inbound</th><th>Role · attempt</th><th>Status</th><th>Confidence</th><th>Reason / outcome</th></tr></thead><tbody>
        {cs.map((x: any) => { const r = json(x.result_json); const q = json(x.request_json); return <tr key={x.id}><td>{dt(x.created_at)}</td><td><a href={hrefTab("inspector", { c: x.conversation_id })}>#{x.conversation_id}</a> / msg {x.inbound_id}</td><td>{x.role} · {x.attempt}</td><td>{x.status}</td><td>{x.confidence ?? "—"}</td><td><b>{x.summary || "—"}</b><details><summary>request / result</summary><p>Question: {String(q.customer_question || "—").slice(0,500)}</p><p>Uncertainty: {JSON.stringify(q.uncertainty || {})}</p><p>Draft: {String(q.sales_draft || "—").slice(0,500)}</p><p>Decision: {r.decision || "—"} · needs_supervisor {String(r.needs_supervisor ?? "")} · remaining: {r.remaining_uncertainty || "—"}</p><p>Facts: {Array.isArray(r.facts) ? r.facts.join(" · ") : r.facts || "—"} · Evidence: {Array.isArray(r.evidence) ? r.evidence.join(" · ") : r.evidence || "—"}</p><p>Reply: {String(r.reply || "—").slice(0,500)}</p></details></td></tr>; })}
      </tbody></table></article> : <article><p>No consultation records in this range.</p></article>}
    </>);
  }

  if (tab === "corrections") {
    const cs = await safe(rows<any>("SELECT * FROM sales_corrections WHERE created_at>=? AND created_at<? ORDER BY id DESC LIMIT 200", [rr.fromS, rr.toS]), []);
    const vb = await safe(rows<any>("SELECT target,verdict,COUNT(*) n FROM sales_quality_verdicts WHERE created_at>=? AND created_at<? GROUP BY target,verdict", [rr.fromS, rr.toS]), []);
    const accepted = cs.filter((x: any) => x.outcome === "accepted").length;
    content = (<>
      <article><h3>Mistakes & corrections</h3><p>Correction attempts: {cs.length} · accepted: {accepted} · rejected: {cs.filter((x: any) => x.outcome === "rejected").length} · success rate {pct(accepted, cs.length)}. Max two automatic attempts per customer-message generation.</p>
        <p>Staff verdicts in range: {vb.length ? vb.map((v: any) => v.target + "/" + v.verdict + " " + v.n).join(" · ") : "none recorded yet"}.</p>
        <p>Use the Conversation Inspector for evidence, correct-answer training submission, and verdicts. Training corrections still require existing AI Training approval.</p></article>
      {cs.length ? <article><table><thead><tr><th>When</th><th>Conversation / inbound</th><th>Attempt</th><th>Reviewer</th><th>Issue</th><th>Outcome</th><th>Before → After</th></tr></thead><tbody>
        {cs.map((x: any) => <tr key={x.id}><td>{dt(x.created_at)}</td><td><a href={hrefTab("inspector", { c: x.conversation_id })}>#{x.conversation_id}</a> / {x.inbound_id}</td><td>{x.attempt}</td><td>{x.reviewer}</td><td>{x.issue_type || "—"}</td><td>{x.outcome}</td><td><details><summary>compare</summary><p><b>Before:</b> {String(x.before_text || "").slice(0,800)}</p><p><b>After:</b> {String(x.after_text || "").slice(0,800)}</p><p>{x.detail || ""}</p></details></td></tr>)}
      </tbody></table></article> : <article><p>No correction attempts in this range.</p></article>}
    </>);
  }

  if (tab === "holds") {
    const held = await safe(rows<any>("SELECT s.conversation_id,s.paused_by,s.needs_staff_reason,s.updated_at,c.mode,cu.full_name,cu.country,s.answered_through_id,(SELECT COALESCE(MAX(id),0) FROM messages m WHERE m.conversation_id=s.conversation_id AND m.sender='customer' AND m.direction='inbound') latest_inbound FROM conversation_state s JOIN conversations c ON c.id=s.conversation_id LEFT JOIN customers cu ON cu.id=c.customer_id WHERE s.paused_by='supervisor_wait' ORDER BY s.updated_at DESC"), []);
    const hist = await safe(rows<any>("SELECT conversation_id,COUNT(*) n,MAX(created_at) latest FROM ai_agent_events WHERE event_type='supervisor_waiting_for_staff' AND created_at>=? AND created_at<? GROUP BY conversation_id ORDER BY latest DESC LIMIT 30", [rr.fromS, rr.toS]), []);
    const byClass: Record<string, number> = {}; for (const h of held) byClass[holdClass(h.needs_staff_reason)] = (byClass[holdClass(h.needs_staff_reason)] || 0) + 1;
    content = (<>
      <article><h3>Supervisor holds — current ({held.length})</h3><p>{Object.entries(byClass).map(([k, v]) => k + ": " + v).join(" · ") || "None."}</p>
        <p>Holds are never cleared automatically here. “Unnecessary” requires an explicit administrator verdict; releasing also clears the queued reply, and does not send a historical answer.</p></article>
      {held.map((h: any) => <article key={h.conversation_id}><h4><a href={hrefTab("inspector", { c: h.conversation_id })}>Conversation #{h.conversation_id} — {h.full_name || "Customer"} · {h.country || "—"}</a></h4>
        <p><b>Class (rule):</b> {holdClass(h.needs_staff_reason)} · held since {dt(h.updated_at)} · mode {h.mode} · last inbound {h.latest_inbound} · answered through {h.answered_through_id}</p>
        <p className="muted">{h.needs_staff_reason}</p>
        <form action={saveQuality}><input type="hidden" name="op" value="hold_verdict"/><input type="hidden" name="conversation_id" value={h.conversation_id}/><input type="hidden" name="tab" value="holds"/>
          <select name="verdict"><option value="necessary">Necessary human intervention</option><option value="unnecessary">Unnecessary hold</option></select><input name="note" placeholder="evidence / root cause" required/><label><input type="checkbox" name="release" value="1"/> Release this hold now (never auto-sends)</label><button>Record hold verdict</button></form></article>)}
      <article><h3>Hold events (this range: {hist.length} conversations)</h3>{hist.length ? <ul>{hist.map((x: any) => <li key={x.conversation_id}><a href={hrefTab("inspector", { c: x.conversation_id })}>#{x.conversation_id}</a> — {x.n} event(s), latest {dt(x.latest)}</li>)}</ul> : <p>None in this range.</p>}
        <p>See the Quality overview for the full event count.</p></article>
    </>);
  }

  if (tab === "human") {
    const h = await safe(rows<any>("SELECT c.id,c.mode,c.takeover_by,c.takeover_at,c.last_message_at,cu.full_name,cu.country FROM conversations c LEFT JOIN customers cu ON cu.id=c.customer_id WHERE c.mode='human' OR EXISTS(SELECT 1 FROM ai_agent_events e WHERE e.conversation_id=c.id AND e.event_type='staff_echo' AND e.created_at>=? AND e.created_at<?) ORDER BY c.last_message_at DESC LIMIT 40", [rr.fromS, rr.toS]), []);
    const hs = await safe(one<any>("SELECT COUNT(*) n FROM ai_agent_events WHERE event_type='staff_echo' AND created_at>=? AND created_at<?", [rr.fromS, rr.toS]), {});
    const hm = await safe(one<any>("SELECT COUNT(*) n FROM conversations WHERE mode='human'"), {});
    content = (<>
      <article><h3>Human assistance</h3><p>Staff echoes in range: {Number(hs.n || 0)} · conversations currently in human mode: {Number(hm.n || 0)}. Staff takeover and pauses are preserved; the AI never replies over a human takeover.</p></article>
      <article>{h.length ? <table><thead><tr><th>Conversation</th><th>Customer</th><th>Mode</th><th>Taken over by / at</th><th>Last message</th></tr></thead><tbody>{h.map((x: any) => <tr key={x.id}><td><a href={hrefTab("inspector", { c: x.id })}>#{x.id}</a></td><td>{x.full_name || "—"} · {x.country || "—"}</td><td>{x.mode}</td><td>{x.takeover_by || "—"} · {dt(x.takeover_at)}</td><td>{dt(x.last_message_at)}</td></tr>)}</tbody></table> : <p>No human-assisted conversations in this range.</p>}</article>
    </>);
  }

  if (tab === "performance") {
    const wr = await safe(rows<any>("SELECT d.conversation_id,d.inbound_id,d.updated_at,m.created_at inbound_at,TIMESTAMPDIFF(SECOND,m.created_at,d.updated_at) wait_sec FROM sales_dispatch d LEFT JOIN messages m ON m.id=d.inbound_id WHERE d.status='accepted' AND d.updated_at>=? AND d.updated_at<? ORDER BY d.updated_at DESC LIMIT 2000", [rr.fromS, rr.toS]), []);
    const waits = wr.map((x: any) => Number(x.wait_sec)).filter((x: number) => Number.isFinite(x));
    const ex = waits.filter((x: number) => x >= 60).map((x: number) => x - 60);
    const ac = await safe(rows<any>("SELECT JSON_UNQUOTE(JSON_EXTRACT(details,'$.work')) w,JSON_UNQUOTE(JSON_EXTRACT(details,'$.supervisor')) s,COUNT(*) n FROM ai_agent_events WHERE event_type='draft_decision' AND created_at>=? AND created_at<? GROUP BY w,s", [rr.fromS, rr.toS]), []);
    const unavailable = await safe(rows<any>("SELECT role,status,COUNT(*) n FROM sales_consultations WHERE created_at>=? AND created_at<? AND status<>'completed' GROUP BY role,status", [rr.fromS, rr.toS]), []);
    content = (<>
      <article><h3>Response performance</h3><p>Accepted replies in range: {wr.length}. Wait = accepted dispatch timestamp − customer inbound timestamp. This includes explicit manual AI Reply Now overrides, which may be below 60s. Intentional delay remains 60 seconds.</p>
        <div className="tiles"><article><small>Average wait</small><h2>{mean(waits) ?? "—"} s</h2></article><article><small>Median extra beyond 60 s</small><h2>{ex.length ? pctl(ex, 50) : "—"} s</h2></article><article><small>P95 extra beyond 60 s</small><h2>{ex.length ? pctl(ex, 95) : "—"} s</h2></article><article><small>Average extra beyond 60 s</small><h2>{ex.length ? mean(ex) : "—"} s</h2></article></div>
        <p>Draft decision mix: {ac.length ? ac.map((x: any) => (x.w || "none") + "/" + (x.s || "none") + " " + x.n).join(" · ") : "no records"}. Unavailable/skipped reviews: {unavailable.length ? unavailable.map((x: any) => x.role + "/" + x.status + " " + x.n).join(" · ") : "0"}.</p></article>
      <article><h3>Recent accepted turns</h3><table><thead><tr><th>Conversation</th><th>Inbound</th><th>Accepted</th><th>Wait (s)</th><th>Extra beyond 60 (s)</th></tr></thead><tbody>{wr.slice(0, 40).map((x: any) => <tr key={x.conversation_id + ":" + x.inbound_id}><td><a href={hrefTab("inspector", { c: x.conversation_id })}>#{x.conversation_id}</a></td><td>{x.inbound_id}</td><td>{dt(x.updated_at)}</td><td>{x.wait_sec}</td><td>{Math.max(0, Number(x.wait_sec) - 60)}</td></tr>)}</tbody></table></article>
    </>);
  }

  if (tab === "engagement") {
    const eng = await safe(one<any>("SELECT COUNT(DISTINCT d.conversation_id) replied, SUM(EXISTS(SELECT 1 FROM messages m WHERE m.conversation_id=d.conversation_id AND m.sender='customer' AND m.direction='inbound' AND m.created_at>d.updated_at)) replied_after FROM sales_dispatch d WHERE d.status='accepted' AND d.updated_at>=? AND d.updated_at<?", [rr.fromS, rr.toS]), {});
    const stopped = await safe(one<any>("SELECT COUNT(DISTINCT d.conversation_id) n FROM sales_dispatch d WHERE d.status='accepted' AND d.updated_at>=? AND d.updated_at<? AND d.updated_at<NOW()-INTERVAL 24 HOUR AND NOT EXISTS(SELECT 1 FROM messages m WHERE m.conversation_id=d.conversation_id AND m.sender='customer' AND m.direction='inbound' AND m.created_at>d.updated_at)", [rr.fromS, rr.toS]), {});
    const repeated = await safe(one<any>("SELECT COUNT(*) n FROM (SELECT conversation_id,LOWER(TRIM(body)) b,COUNT(*) c FROM messages WHERE sender='customer' AND direction='inbound' AND created_at>=? AND created_at<? AND body IS NOT NULL AND CHAR_LENGTH(body)>5 GROUP BY conversation_id,b HAVING c>1) x", [rr.fromS, rr.toS]), {});
    const examples = await safe(rows<any>("SELECT conversation_id,LOWER(TRIM(body)) b,COUNT(*) c FROM messages WHERE sender='customer' AND direction='inbound' AND created_at>=? AND created_at<? AND body IS NOT NULL AND CHAR_LENGTH(body)>5 GROUP BY conversation_id,b HAVING c>1 ORDER BY c DESC LIMIT 15", [rr.fromS, rr.toS]), []);
    content = (<>
      <article><h3>Customer engagement</h3><div className="tiles"><article><small>Conversations with an accepted AI reply</small><h2>{Number(eng.replied || 0)}</h2></article><article><small>Customer replied after AI answer</small><h2>{Number(eng.replied_after || 0)}</h2></article><article><small>Stopped after AI answer (24h+ window)</small><h2>{Number(stopped.n || 0)}</h2></article><article><small>Repeated question groups</small><h2>{Number(repeated.n || 0)}</h2></article></div>
        <p>“Stopped responding” is only observed: it does not prove the AI made a mistake. Conversations with an accepted reply less than 24h ago are excluded.</p></article>
      <article><h3>Repeated customer question groups (examples)</h3>{examples.length ? <ul>{examples.map((x: any, i: number) => <li key={i}><a href={hrefTab("inspector", { c: x.conversation_id })}>#{x.conversation_id}</a> × {x.c}: {String(x.b).slice(0, 300)}</li>)}</ul> : <p>None in this range.</p>}</article>
    </>);
  }

  return (
    <AdminShell>
      <main className="adminPage suite qc">
        <header><small>SKY CARS / CONVERSATION QUALITY</small><h1>{TABS[tab as keyof typeof TABS]}</h1><p>Internal intelligence, consultation evidence, correction and delivery quality. Date range: {dt(rr.fromS)} → {dt(rr.toS)}.</p></header>
        <nav>{Object.entries(TABS).map(([id, name]) => <a key={id} aria-current={tab === id ? "page" : undefined} href={hrefTab(id)}>{name}</a>)}</nav>
        <form method="get" action="/admin/conversation-quality">
          <input type="hidden" name="tab" value={tab}/><input type="hidden" name="c" value={str(p.c)}/>
          <label>Range <select name="range" defaultValue={rr.range}>{Object.entries(RANGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>From <input type="date" name="from" defaultValue={rr.from}/></label>
          <label>To <input type="date" name="to" defaultValue={rr.to}/></label>
          <button>Apply quality filter</button>
          <span className="muted">Filters (customer/country/vehicle/agent/status/mistake) are on the Conversation Inspector tab. All daily statistics honor the selected date range.</span>
        </form>
        {err.length ? <p role="alert" className="bad">{err[0]}</p> : null}
        {content}
      </main>
    </AdminShell>
  );
}
