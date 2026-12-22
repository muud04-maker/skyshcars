import { redirect } from "next/navigation";
import { getAdminSession } from "../../../lib/admin";
import { desk } from "../../../lib/sales-suite";
import { one, rows } from "../../../lib/db";
import { stages, reasons } from "../../../lib/ai-rules/suite";
import { carTitle, alternatives } from "../../../lib/ai-rules/vehicle-answer";
import { loadAiCars } from "../../../lib/ai-catalog";
import { workflowJobs, workflowEvents } from "../../../lib/agent-workflow";
import { whatsappConfigured } from "../../../lib/meta";
import { facebookConfigured } from "../../../lib/facebook";
import { SITE_URL } from "../../../lib/site";
import { save } from "./actions";
import AdminShell from "../_components/AdminShell";
import "./suite.css";
export const dynamic = "force-dynamic";
const tabs = {
  overview: "Owner report",
  pipeline: "Pipeline",
  quotes: "Quotations",
  ads: "Manual ads",
  stock: "Inventory",
  room: "Agent room",
  lab: "Training lab",
  health: "Health",
};
const date = (x: any) =>
  new Date(x).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC";
function counts(items: string[]) {
  const map = new Map<string, number>();
  for (const x of items)
    map.set(x || "Unknown", (map.get(x || "Unknown") || 0) + 1);
  return (
    [...map]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([k, v]) => k + " (" + v + ")")
      .join(" · ") || "—"
  );
}
function Fields({ op, id }: { op: string; id: number }) {
  return (
    <>
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="id" value={id} />
    </>
  );
}
const qualified = (x: any) =>
  !x.stop &&
  x.stage !== "Lost" &&
  (x.score >= 45 ||
    ["Qualified", "Quote requested", "Quoted", "Negotiating", "Won"].includes(
      x.stage,
    ));
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const admin = await getAdminSession();
  if (!admin) redirect("/admin/login");
  if (admin.role === "staff") redirect("/admin");
  const p = await searchParams,
    tab = Object.hasOwn(tabs, p.tab) ? p.tab : "overview",
    q = String(p.q || "")
      .trim()
      .toLowerCase();
  const leads = await desk();
  const cars = ["overview", "pipeline", "stock", "quotes"].includes(tab)
    ? await loadAiCars()
    : [];
  const offers = ["quotes", "overview"].includes(tab)
    ? await rows(
        "SELECT o.*,o.expires>NOW() valid,v.status,v.price_usd,v.stock_no FROM sc_offers o LEFT JOIN vehicles v ON v.id=o.vehicle_id ORDER BY o.id DESC LIMIT 500",
      )
    : [];
  const list = leads.filter(
    (x) =>
      (!p.stage || p.stage === x.stage) &&
      [x.full_name, x.country, x.question, x.id, x.stage, x.topics.join(" ")]
        .join(" ")
        .toLowerCase()
        .includes(q),
  );
  const page = Math.min(
    Math.max(1, Math.floor(Number(p.page) || 1)),
    Math.ceil(list.length / 25) || 1,
  );
  const address = (n: number) =>
    "?" +
    new URLSearchParams({ tab, q, stage: p.stage || "", page: String(n) });
  const overview =
    tab === "overview"
      ? await one<any>(`SELECT
      (SELECT COUNT(*) FROM customers WHERE created_at >= NOW() - INTERVAL 24 HOUR) newCustomers,
      (SELECT COUNT(*) FROM conversations WHERE archived_at IS NULL AND last_message_at >= NOW() - INTERVAL 24 HOUR) activeChats,
      (SELECT COUNT(*) FROM sc_offers WHERE created >= NOW() - INTERVAL 24 HOUR) quotes24h,
      (SELECT COUNT(*) FROM sc_offers WHERE accepted IS NOT NULL AND accepted >= NOW() - INTERVAL 24 HOUR) accepted24h
    `).catch(() => null)
      : null;
  const stamps = leads
    .map((x) => new Date(x.last_message_at).getTime())
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const sampleRange = stamps.length
    ? date(stamps[0]).slice(0, 10) + " – " + date(stamps[stamps.length - 1]).slice(0, 10)
    : "—";
  const popular = (() => {
    if (tab !== "overview") return [] as string[];
    const m = new Map<number, number>();
    for (const x of leads) if (Number(x.vehicle)) m.set(Number(x.vehicle), (m.get(Number(x.vehicle)) || 0) + 1);
    return [...m]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, n]) => {
        const c = cars.find((c) => c.id === id);
        return (c ? c.stock_no + " · " + carTitle(c) : "#" + id) + " (" + n + ")";
      });
  })();
  const metrics = [
    [
      "Open chats",
      leads.filter((x) => !["Won", "Lost"].includes(x.stage)).length,
    ],
    ["Qualified incl. won", leads.filter(qualified).length],
    [
      "Priority buyers (75+)",
      leads.filter((x) => qualified(x) && !["Won", "Lost"].includes(x.stage) && x.score >= 75).length,
    ],
    ["Needs staff", leads.filter((x) => x.needs_staff).length],
    ["Won", leads.filter((x) => x.stage === "Won").length],
    ["Lost", leads.filter((x) => x.stage === "Lost").length],
    ["Quote interest", offers.filter((x) => x.accepted && !x.revoked).length],
    ["New customers · 24h", Number(overview?.newCustomers || 0)],
    ["Active chats · 24h", Number(overview?.activeChats || 0)],
    ["Quotes · 24h", Number(overview?.quotes24h || 0)],
    ["Quote acceptances · 24h", Number(overview?.accepted24h || 0)],
  ];
  const jobs = tab === "room" ? await workflowJobs({ limit: 30 }) : [];
  const events = jobs.some((j) => j.id === Number(p.job))
    ? await workflowEvents(Number(p.job))
    : [];
  const assets = tab === "stock" ? await rows("SELECT * FROM sc_assets") : [];
  const market =
    tab === "stock"
      ? await rows("SELECT * FROM sc_market ORDER BY id DESC")
      : [];
  const dupes =
    tab === "stock"
      ? await rows(
          "SELECT GROUP_CONCAT(DISTINCT vehicle_id) ids FROM vehicle_media WHERE media_type='image' AND review_status='approved' AND url<>'' GROUP BY url HAVING COUNT(DISTINCT vehicle_id)>1 LIMIT 30",
        )
      : [];
  const supplier =
    tab === "stock"
      ? await rows(
          "SELECT id,text_body FROM whatsapp_verified_messages WHERE text_body REGEXP 'sold|price change|reduced|已售|降价|vendu' ORDER BY id DESC LIMIT 12",
        ).catch(() => null)
      : [];
  const ticks =
    tab === "health"
      ? await rows(
          "SELECT *,TIMESTAMPDIFF(SECOND,seen,NOW()) age FROM sc_ticks",
        )
      : [];
  const reports =
    tab === "health"
      ? await rows("SELECT * FROM sc_reports ORDER BY report_day DESC LIMIT 3")
      : [];
  const size =
    tab === "health"
      ? await rows(
          "SELECT ROUND(SUM(data_length+index_length)/1048576,1) mb FROM information_schema.tables WHERE table_schema=DATABASE()",
        ).catch(() => [])
      : [];
  const social =
    tab === "health"
      ? await rows(
          "SELECT vehicle_id,channel,state FROM social_publications WHERE state IN ('failed','uncertain') ORDER BY last_attempt_at DESC LIMIT 30",
        ).catch(() => null)
      : [];
  const runs =
    tab === "lab"
      ? await rows("SELECT * FROM sc_runs ORDER BY id DESC LIMIT 10")
      : [];
  const alerts = leads.filter(
    (x) =>
      x.pending_ai_reply_at &&
      Date.now() - new Date(x.pending_ai_reply_at).getTime() > 60000,
  );
  const ads =
    tab === "ads"
      ? await rows(
          "SELECT a.*,v.stock_no,s.usd FROM ai_ad_campaigns a LEFT JOIN vehicles v ON v.id=a.vehicle_id LEFT JOIN sc_spend s ON s.campaign_id=a.id ORDER BY a.id DESC",
        )
      : [];
  return (
    <AdminShell>
      <main className="adminPage suite">
        <header>
          <small>SKY CARS / SALES OPERATIONS</small>
          <h1>{tabs[tab as keyof typeof tabs]}</h1>
          <p><a href="/admin/conversation-quality">Conversation Quality Control Center</a></p>
          <p>
            Latest {leads.length} unarchived conversations · Up to 1,000 ·{" "}
            <a href="?tab=health">{alerts.length} overdue</a>
          </p>
        </header>
        <nav>
          {Object.entries(tabs).map(([id, name]) => (
            <a
              key={id}
              aria-current={tab === id ? "page" : undefined}
              href={"?tab=" + id}
            >
              {name}
            </a>
          ))}
        </nav>
        {p.notice && <p role="status">{p.notice}</p>}
        {tab === "overview" && (
          <>
            <div className="tiles">
              {metrics.map(([k, n]) => (
                <article key={k}>
                  <small>{k}</small>
                  <h2>{n}</h2>
                </article>
              ))}
            </div>
            <article>
              <h3>Sales breakdown</h3>
              <p>{counts(leads.map((x) => x.stage))}</p>
              <h3>Why deals were lost</h3>
              <p>
                {counts(
                  leads.filter((x) => x.stage === "Lost").map((x) => x.reason),
                )}
              </p>
              <h3>Buyer topics</h3>
              <p>{counts(leads.flatMap((x) => x.topics))}</p>
              <h3>Markets</h3>
              <p>{counts(leads.map((x) => x.country))}</p>
              <h3>Most discussed current vehicles</h3>
              <p>{popular.join(" · ") || "—"}</p>
              <p>
                Sample: newest up to 1,000 unarchived chats ({leads.length}
                {" "}loaded), last-message range {sampleRange}. Counts without a
                “24h” label cover this whole sample. Stages are suggested until
                saved. Only staff record wins and losses. Interest uses the last
                500 quotes. Scores are triage hints, not probabilities.
              </p>
              <a
                href={
                  "https://wa.me/?text=" +
                  encodeURIComponent(
                    "Sky Cars · " +
                      date(Date.now()) +
                      "\nLatest " +
                      leads.length +
                      " chats\n" +
                      metrics.map((m) => m.join(" · ")).join("\n"),
                  )
                }
              >
                Share aggregate report via WhatsApp
              </a>
            </article>
            <article>
              <h3>Priority conversations</h3>
              {leads
                .filter((x) => qualified(x) && x.stage !== "Won")
                .slice(0, 8)
                .map((x) => (
                  <p key={x.id}>
                    <a href={"?tab=pipeline&q=" + x.id}>
                      #{x.id} {x.full_name}
                    </a>{" "}
                    · {x.country} · {x.next}
                  </p>
                ))}
            </article>
          </>
        )}
        {tab === "pipeline" && (
          <>
            <form>
              <input type="hidden" name="tab" value={tab} />
              <input
                name="q"
                placeholder="Customer, country, topic or ID"
                defaultValue={q}
              />
              <select name="stage" defaultValue={p.stage}>
                <option value="">All stages</option>
                {stages.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <button>Search</button>
            </form>
            <p>
              {list.length} results · Intent uses the latest customer text and
              vehicle focus. Quality checks the latest AI reply for style and
              price cues. Scores are estimates.
            </p>
            {list.slice((page - 1) * 25, page * 25).map((x) => {
              const car = cars.find((c) => c.id === Number(x.vehicle));
              return (
                <article key={x.id}>
                  <small>
                    {x.channel} · {x.country} · Intent {x.score}/100 · History{" "}
                    {x.history_score ?? "—"} · {x.topics.join(" / ")}{" "}
                    {x.needs_staff ? " · STAFF REVIEW" : ""}
                  </small>
                  <h3>
                    <a href={"/admin/whatsapp?focus=" + x.id}>
                      #{x.id} {x.full_name || "Customer"}
                    </a>{" "}
                    · {x.stage}
                  </h3>
                  <p>{x.question}</p>
                  <p>
                    <b>{x.next}</b> · Suggested stage {x.suggested}
                  </p>
                  {car && !x.stop && (
                    <p>
                      {car.stock_no} · Alternatives{" "}
                      {alternatives(cars, car, { limit: 2 }).map((c) => (
                        <a key={c.id} href={"/vehicles/" + c.id}>
                          {c.stock_no} USD {c.price_usd}{" "}
                        </a>
                      ))}
                    </p>
                  )}
                  <form action={save}>
                    <Fields op="deal" id={x.id} />
                    <select name="stage" defaultValue={x.stage}>
                      {stages.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                    <select name="reason" defaultValue={x.reason || ""}>
                      <option value="">Loss reason</option>
                      {reasons.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                    <input
                      name="note"
                      maxLength={500}
                      defaultValue={x.note || ""}
                      placeholder="Next step"
                    />
                    <button>Save stage</button>
                    {!x.stop && (
                      <a
                        href={
                          "?tab=quotes&id=" + x.id + "&v=" + (x.vehicle || "")
                        }
                      >
                        Create quote
                      </a>
                    )}
                  </form>
                  {x.reply && (
                    <details>
                      <summary>
                        Latest AI reply · {x.quality}/100 {x.flags.join(" · ")}
                      </summary>
                      <p>{x.reply}</p>
                      <form action={save}>
                        <Fields op="teach" id={x.rid} />
                        <input name="reason" required placeholder="Reason" />
                        <textarea
                          required
                          name="correction"
                          placeholder="Correct answer"
                        />
                        <button>Submit for review</button>
                      </form>
                    </details>
                  )}
                </article>
              );
            })}
            {page > 1 && <a href={address(page - 1)}>Previous </a>}
            {page * 25 < list.length && (
              <a href={address(page + 1)}>Next page</a>
            )}
          </>
        )}
        {tab === "quotes" && (
          <>
            <article>
              <h3>Approve a quotation</h3>
              <a href="/admin/quotes">Incoming requests</a>
              <form action={save}>
                <input type="hidden" name="op" value="quote" />
                <select required name="id" defaultValue={p.id || ""}>
                  <option value="">Conversation</option>
                  {leads
                    .filter((x) => !x.stop)
                    .map((x) => (
                      <option value={x.id} key={x.id}>
                        #{x.id} {x.full_name}
                      </option>
                    ))}
                </select>
                <select required name="vehicle" defaultValue={p.v || ""}>
                  <option value="">Vehicle</option>
                  {cars
                    .filter((c) => c.price_usd)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.stock_no} · {carTitle(c)} · USD {c.price_usd}
                      </option>
                    ))}
                </select>
                <label>
                  Discount USD{" "}
                  <input
                    type="number"
                    min="0"
                    step=".01"
                    name="discount"
                    defaultValue="0"
                  />
                </label>
                <select name="days">
                  {[1, 3, 7, 14].map((n) => (
                    <option key={n} value={n}>
                      {n} days
                    </option>
                  ))}
                </select>
                <button>Approve and create</button>
              </form>
              <p>
                Share privately. Anyone with the link can record interest.
                Confirm the customer and stock in chat.
              </p>
            </article>
            {offers.map((o) => {
              const d = JSON.parse(o.details),
                url = SITE_URL + "/offer/" + o.token,
                active =
                  !o.revoked &&
                  o.valid &&
                  o.status === "available" &&
                  Number(o.price_usd) === d.list &&
                  o.stock_no === d.stock &&
                  cars.some((c) => c.id === o.vehicle_id);
              return (
                <article key={o.id}>
                  <h3>
                    SC-{o.id} · {d.title} · USD {d.price}
                  </h3>
                  <p>
                    Chat #{o.conversation_id} · {o.actor} ·{" "}
                    {o.revoked ? "Revoked" : active ? "Current" : "Inactive"} ·
                    Expires {date(o.expires)}{" "}
                    {o.accepted
                      ? " · Interest recorded " + date(o.accepted)
                      : ""}
                  </p>
                  {!o.revoked && (
                    <form action={save}>
                      <Fields op="revoke" id={o.id} />
                      {active && (
                        <>
                          <a href={"/offer/" + o.token}>Open / PDF</a>
                          <a
                            href={
                              "https://wa.me/?text=" +
                              encodeURIComponent(
                                "Sky Cars quotation SC-" + o.id + " " + url,
                              )
                            }
                          >
                            Share on WhatsApp
                          </a>
                        </>
                      )}
                      <button>Revoke</button>
                    </form>
                  )}
                </article>
              );
            })}
          </>
        )}
        {tab === "ads" && (
          <>
            <p>
              <a href="/admin/campaigns">Manage campaigns</a> · Matches the last
              referral source ID to a unique Facebook reference. Spend is
              manually entered for this sample.
            </p>
            {ads.map((a) => {
              const unique =
                a.facebook_ref &&
                ads.filter((b) => b.facebook_ref === a.facebook_ref).length ===
                  1;
              const group = unique
                  ? leads.filter((x) => x.source_id === a.facebook_ref)
                  : [],
                n = group.filter(qualified).length;
              return (
                <article key={a.id}>
                  <h3>
                    #{a.id} · {a.stock_no} · {a.status}
                  </h3>
                  <p>
                    {!unique
                      ? "Check missing or duplicate reference"
                      : group.length +
                        " chats · " +
                        n +
                        " qualified · " +
                        group.filter((x) => x.stage === "Won").length +
                        " won · " +
                        (n && a.usd != null
                          ? "USD " +
                            (a.usd / n).toFixed(2) +
                            " per qualified chat"
                          : "Cost unavailable")}
                  </p>
                  <p>
                    {counts(group.map((x) => x.country))} ·{" "}
                    {counts(group.flatMap((x) => x.topics))}
                  </p>
                  <p>
                    {!group.length
                      ? "Check attribution before adjusting spend"
                      : !n
                        ? "Review audience and advertised price"
                        : "Review qualified conversations before scaling"}
                  </p>
                  <form action={save}>
                    <Fields op="spend" id={a.id} />
                    <input
                      required
                      type="number"
                      name="usd"
                      step=".01"
                      min="0"
                      placeholder="Spend USD"
                      defaultValue={a.usd}
                    />
                    <button>Save spend</button>
                  </form>
                </article>
              );
            })}
          </>
        )}
        {tab === "stock" && (
          <>
            <article>
              <h3>Supplier review</h3>
              <a href="/admin/verified-contacts">Verified contacts</a> ·{" "}
              <a href="/admin/telegram">Telegram</a> ·{" "}
              <a href="/admin/photo-check">Photo checks</a>
              <p>
                Shared photo URLs across vehicle IDs ·{" "}
                {dupes.map((x) => x.ids).join(" / ") || "None found"}
              </p>
              {supplier === null
                ? "Supplier feed unavailable"
                : supplier.map((x) => (
                    <p key={x.id}>
                      #{x.id} · {x.text_body?.slice(0, 200)}
                    </p>
                  ))}
            </article>
            <form>
              <input type="hidden" name="tab" value="stock" />
              <input name="q" defaultValue={q} placeholder="Model or stock" />
              <button>Find</button>
            </form>
            <p>
              Eligible inventory by conversation count. Verify supplier notices
              before changing stock. External prices are reference only.
            </p>
            {cars
              .map((c) => ({
                c,
                n: leads.filter((l) => Number(l.vehicle) === c.id).length,
              }))
              .filter(({ c }) =>
                (c.stock_no + " " + carTitle(c)).toLowerCase().includes(q),
              )
              .sort((a, b) => b.n - a.n)
              .map(({ c, n }) => {
                const a = assets.find((x) => x.vehicle_id === c.id),
                  m = market.find((x) => x.vehicle_id === c.id);
                return (
                  <article key={c.id}>
                    <details>
                      <summary>
                        {c.stock_no} · {carTitle(c)} · USD {c.price_usd || "—"}{" "}
                        · {n} chats{" "}
                        {!c.exact_photo_count ? " · Missing photos" : ""}{" "}
                        {Date.now() - new Date(c.created_at).getTime() >
                        30 * 86400000
                          ? " · Over 30 days"
                          : ""}
                      </summary>
                      <p>
                        <a href={"/vehicles/" + c.id}>View listing</a> ·{" "}
                        {n >= 3
                          ? "Check supply for similar vehicles"
                          : "Review listing and price"}
                      </p>
                      {m && (
                        <p>
                          <a href={m.source} rel="noreferrer" target="_blank">
                            Market reference
                          </a>{" "}
                          USD {m.usd} · {date(m.created)} · Difference USD{" "}
                          {c.price_usd ? (c.price_usd - m.usd).toFixed(2) : "—"}
                        </p>
                      )}
                      <form action={save}>
                        <Fields op="market" id={c.id} />
                        <input
                          name="source"
                          type="url"
                          placeholder="Public source https://"
                          required
                        />
                        <input
                          name="usd"
                          type="number"
                          min=".01"
                          step=".01"
                          required
                          placeholder="Price USD"
                        />
                        <button>Add reference</button>
                      </form>
                      <form action={save}>
                        <Fields op="assets" id={c.id} />
                        <input
                          name="video"
                          type="url"
                          defaultValue={a?.video}
                          placeholder="Video https://"
                        />
                        <input
                          name="inspection"
                          type="url"
                          defaultValue={a?.inspection}
                          placeholder="Inspection https://"
                        />
                        <button>Publish links</button>
                      </form>
                    </details>
                  </article>
                );
              })}
          </>
        )}
        {tab === "room" && (
          <>
            <article>
              <a href="/admin/ai-agents">Workflow controls</a> ·{" "}
              <a href="/admin/ai-agents/oversight">Reply oversight</a>
              {events.map((e) => (
                <p key={e.id}>
                  {date(e.created_at)} · {e.agent} · {e.action} · {e.status} ·{" "}
                  {e.body}
                </p>
              ))}
            </article>
            {jobs.map((j) => (
              <article key={j.id}>
                <h3>
                  <a href={"?tab=room&job=" + j.id}>
                    #{j.id} {j.title}
                  </a>{" "}
                  · {j.status}
                </h3>
                <p>Sales · {j.sales_report || j.question}</p>
                <p>Work · {j.work_directive || j.work_report || "—"}</p>
                <p>
                  Supervisor ·{" "}
                  {j.supervisor_directive || j.supervisor_report || "—"}
                </p>
              </article>
            ))}
            <article>
              <h3>Latest agent events</h3>
              {(
                await rows(
                  "SELECT * FROM ai_agent_events ORDER BY id DESC LIMIT 40",
                )
              ).map((e) => (
                <details key={e.id}>
                  <summary>
                    {date(e.created_at)} · #{e.conversation_id} · {e.event_type}{" "}
                    · {e.status}
                  </summary>
                  {e.details}
                </details>
              ))}
            </article>
          </>
        )}
        {tab === "lab" && (
          <>
            <article>
              <h3>Reply safety simulation</h3>
              <p>
                Five language drafts and four unsafe cases per priced vehicle,
                up to 60 vehicles. Uses local rules only. No customer messages.
              </p>
              <form action={save}>
                <Fields op="lab" id={1} />
                <button>Run checks</button>
                <a href="/admin/ai-test">Test conversations</a>
                <a href="/admin/ai-training">Review corrections</a>
              </form>
            </article>
            {runs.map((r) => {
              const result = JSON.parse(r.result);
              return (
                <article key={r.id}>
                  <h3>
                    {result.total
                      ? result.total -
                        result.failures.length +
                        " / " +
                        result.total +
                        " passed"
                      : "No priced vehicles"}
                  </h3>
                  <p>
                    {date(r.created)} · {r.actor}
                  </p>
                  {result.failures.map((s: string, i: number) => (
                    <p key={i}>{s}</p>
                  ))}
                </article>
              );
            })}
          </>
        )}
        {tab === "health" && (
          <>
            <article>
              <h3>Worker check-ins</h3>
              {["ai-replies", "automation"].map((k) => {
                const x = ticks.find((t) => t.worker === k);
                return (
                  <p key={k}>
                    {k} ·{" "}
                    {x
                      ? date(x.seen) + (x.age > 300 ? " · Check schedule" : "")
                      : "No check-in yet"}
                  </p>
                );
              })}
              <p>
                Daily owner report ·{" "}
                {process.env.SC_OWNER_REPORT === "enabled"
                  ? "Enabled in environment"
                  : "Off"}{" "}
                ·{" "}
                {reports
                  .map((x) => date(x.report_day).slice(0, 10) + " " + x.state)
                  .join(" / ")}
              </p>
              <p>
                Latest backup recorded by host ·{" "}
                {process.env.SC_BACKUP_AT || "Unknown"}
              </p>
              <p>Database size · {size[0]?.mb ?? "Unknown"} MB</p>
            </article>
            <article>
              <h3>Configuration</h3>
              <p>
                Database connected · Credentials below are checked for presence
                only.
              </p>
              {Object.entries({
                WhatsApp: whatsappConfigured(),
                Facebook: facebookConfigured(),
                Telegram: !!process.env.TELEGRAM_BOT_TOKEN,
                DeepSeek: !!process.env.DEEPSEEK_API_KEY,
              }).map(([k, v]) => (
                <p key={k}>
                  {k} · {v ? "Configured" : "Check settings"}
                </p>
              ))}
              <a href="/admin/whatsapp-health">WhatsApp diagnostics</a> ·{" "}
              <a href="/admin/launch">Launch checks</a> ·{" "}
              <a href="/admin/integrations">Integrations</a>
            </article>
            <article>
              <h3>Overdue replies · {alerts.length}</h3>
              {alerts.map((x) => (
                <p key={x.id}>
                  <a href={"/admin/whatsapp?focus=" + x.id}>
                    #{x.id} · Due {date(x.pending_ai_reply_at)}
                  </a>
                </p>
              ))}
              <a href="/admin/agent-health">Inspect worker activity</a>
            </article>
            <article>
              <h3>Publishing exceptions</h3>
              {social === null
                ? "Publication history unavailable"
                : social.length
                  ? social.map((x) => (
                      <p key={x.vehicle_id + x.channel}>
                        #{x.vehicle_id} · {x.channel} · {x.state}
                      </p>
                    ))
                  : "None recorded"}
              <p>
                <a href="/admin/social">Review before retrying</a> · Verify
                uncertain deliveries first.
              </p>
            </article>
          </>
        )}
      </main>
    </AdminShell>
  );
}
