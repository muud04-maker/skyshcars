import { redirect } from 'next/navigation';
import AdminShell from '../_components/AdminShell';
import { isAdmin } from '../../../lib/admin';
import { rows } from '../../../lib/db';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Priority Buyers', robots: { index: false, follow: false, noarchive: true } };

const SORTS: Record<string, { label: string; sql: string }> = {
  priority: { label: 'Highest priority', sql: 'q.score DESC, q.wants_to_buy DESC, q.last_contact_at DESC' },
  newest: { label: 'Newest activity', sql: 'q.last_contact_at DESC, q.score DESC' },
  oldest: { label: 'Oldest activity', sql: 'q.last_contact_at ASC, q.score DESC' },
  updated: { label: 'Recently updated', sql: 'q.evaluated_at DESC, q.score DESC' },
  low_priority: { label: 'Lowest priority', sql: 'q.score ASC, q.last_contact_at DESC' },
  country: { label: 'Country', sql: 'q.country ASC, q.score DESC' },
  budget_high: { label: 'Highest budget', sql: 'f.budget_max DESC, q.score DESC' },
  budget_low: { label: 'Lowest budget', sql: 'f.budget_max ASC, q.score DESC' },
  stage: { label: 'Buying stage', sql: 'q.wants_to_buy DESC, q.score DESC' },
  urgency: { label: 'Follow-up urgency', sql: 'q.wants_to_buy DESC, q.last_contact_at ASC, q.score DESC' },
  status: { label: 'Status', sql: 'q.band ASC, q.score DESC' },
};
const money = (v: any) => v == null || Number(v) <= 0 ? '—' : '$' + Number(v).toLocaleString('en-US');
const dt = (v: any) => v ? new Date(v).toISOString().slice(0, 16).replace('T', ' ') : '—';
const cleanSignals = (v: any): string[] => {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === 'string') { try { const p = JSON.parse(v); return Array.isArray(p) ? p.map(String) : [String(p)]; } catch { return [v]; } }
  if (v && typeof v === 'object') return Object.values(v).map(String);
  return [];
};
const BUSINESS_MATCH = "EXISTS (SELECT 1 FROM messages bm JOIN conversations bc ON bc.id=bm.conversation_id WHERE bc.customer_id=q.customer_id AND bm.sender='customer' AND bm.direction='inbound' AND bm.body REGEXP '(become (your|a) agent|your agent|authori[sz]ed agent|we (are|r) (a )?(supplier|manufacturer|exporter)|we (can )?supply|we supply|we export|export cars|auto export|trading company|we offer shipping|good.condition cars in stock|owner.s mouth)')";
const stageOf = (x: any) => x.band === 'hot' ? 'Purchase commitment' : Number(x.wants_to_buy) === 1 ? 'Vehicle selected' : Number(x.score) >= 30 ? 'Qualified customer' : 'New inquiry';

export default async function Page({ searchParams }: { searchParams: Promise<any> }) {
  if (!(await isAdmin())) redirect('/admin/login');
  const sp = await searchParams;
  const sortKey = SORTS[String(sp.sort || 'priority')] ? String(sp.sort || 'priority') : 'priority';
  const qtext = String(sp.q || '').trim().slice(0, 100);
  const country = String(sp.country || '').trim().slice(0, 80);
  const band = ['hot', 'warm', 'nurture', 'not_buying'].includes(String(sp.band || '')) ? String(sp.band) : '';
  const contact = ['buyers', 'business', 'all'].includes(String(sp.contact || '')) ? String(sp.contact) : 'buyers';
  const pg = Math.max(1, Number(sp.page) || 1);
  const limit = 50;
  const where: string[] = ['COALESCE(q.do_not_contact,0)=0'];
  const args: any[] = [];
  if (contact === 'buyers') where.push('NOT ' + BUSINESS_MATCH);
  if (contact === 'business') where.push(BUSINESS_MATCH);
  if (qtext) { where.push("(cu.full_name LIKE ? OR cu.phone LIKE ? OR q.summary LIKE ? OR q.country LIKE ?)"); const like = '%' + qtext + '%'; args.push(like, like, like, like); }
  if (country) { where.push('q.country = ?'); args.push(country); }
  if (band) { where.push('q.band = ?'); args.push(band); }
  const base = `FROM customer_qualifications q LEFT JOIN customers cu ON cu.id=q.customer_id LEFT JOIN (SELECT customer_id,MAX(CAST(REPLACE(REPLACE(fact_value,',',''),' ','') AS UNSIGNED)) budget_max FROM customer_facts WHERE active=1 AND fact_key='budget_max' GROUP BY customer_id) f ON f.customer_id=q.customer_id`;
  const wsql = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const all = x => rows<any>('SELECT ' + x + ' ' + base + wsql, args).catch(() => []);
  const bizCount = await rows<any>('SELECT COUNT(*) n ' + base + ' WHERE COALESCE(q.do_not_contact,0)=0 AND ' + BUSINESS_MATCH).then(x => Number(x[0]?.n || 0)).catch(() => 0);
  const [summary, countries, buyers] = await Promise.all([
    all("COUNT(*) total,SUM(q.score>=70) high,SUM(q.score>=50) warm,SUM(q.wants_to_buy=1) wants,SUM(q.last_contact_at>=NOW()-INTERVAL 7 DAY) lastweek,MAX(q.score) maxscore"),
    all("SELECT q.country,COUNT(*) n " + base + " GROUP BY q.country HAVING q.country IS NOT NULL ORDER BY n DESC,q.country LIMIT 60").catch(() => []),
    rows<any>("SELECT q.customer_id,cu.full_name,cu.phone,q.country,q.score,q.band,q.label,q.wants_to_buy,q.summary,q.next_action,q.signals,q.history_count,q.last_contact_at,q.evaluated_at,f.budget_max " + base + wsql + ' ORDER BY ' + SORTS[sortKey].sql + ' LIMIT ' + limit + ' OFFSET ' + ((pg - 1) * limit), args).catch(() => []),
  ]);
  const st = summary[0] || {};
  const total = Number(st.total || 0); const pages = Math.max(1, Math.ceil(total / limit));
  const qlink = (patch: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    const cur: Record<string, any> = { sort: sortKey, q: qtext, country, band, contact: contact === 'buyers' ? '' : contact, page: 1, ...patch };
    for (const [k, v] of Object.entries(cur)) if (v !== undefined && v !== null && v !== '' && !(k === 'page' && Number(v) === 1)) u.set(k, String(v));
    const s = u.toString(); return '/admin/priority-buyers' + (s ? '?' + s : '');
  };
  return <AdminShell><main className="adminPage">
    <div className="adminPageHead"><div><h1>Priority Buyers</h1><p className="muted">Database-wide buyer ranking from recorded purchasing signals — every eligible customer, not a conversation-window sample. Supplier/agent solicitation wording is excluded from the genuine-buyer view; score explanations and source history are one click away.</p></div></div>
    <div style={{display:'flex',gap:10,flexWrap:'wrap',margin:'12px 0'}}>
      <a href={qlink({ band: '' })}><b>{Number(st.total||0).toLocaleString()}</b><br/>eligible customers</a>
      <a href={qlink({ band: 'hot' })}><b>{Number(st.high||0).toLocaleString()}</b><br/>high priority (70+)</a>
      <a href={qlink({ band: 'warm' })}><b>{Number(st.warm||0).toLocaleString()}</b><br/>warm (50+)</a>
      <a href={qlink({ sort: 'newest' })}><b>{Number(st.lastweek||0).toLocaleString()}</b><br/>active last 7 days</a>
      <span><b>{Number(st.maxscore||0)}</b><br/>top score</span>
    </div>
    <form method="get" action="/admin/priority-buyers" style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end'}}>
      <label>Search<br/><input name="q" defaultValue={qtext} placeholder="Name, phone, country, summary"/></label>
      <label>Country<br/><select name="country" defaultValue={country}><option value="">All countries</option>{countries.map((c:any)=><option key={c.country} value={c.country}>{c.country} ({c.n})</option>)}</select></label>
      <label>Priority<br/><select name="band" defaultValue={band}><option value="">All priority levels</option><option value="hot">High priority</option><option value="warm">Warm</option><option value="nurture">Nurturing</option><option value="not_buying">Not buying</option></select></label>
      <label>Contact view<br/><select name="contact" defaultValue={contact}><option value="buyers">Genuine buyer ranking</option><option value="business">Possible business contacts ({bizCount})</option><option value="all">All eligible contacts</option></select></label>
      <label>Sort<br/><select name="sort" defaultValue={sortKey}>{Object.entries(SORTS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></label>
      <button type="submit">Apply</button>
      {qtext||country||band||sortKey!=='priority'||contact!=='buyers' ? <a href="/admin/priority-buyers">Reset</a> : null}
      <span className="muted">Serving page {pg} of {pages}; newest activity is the default for chronological views. Customer ID link opens the complete profile.</span>
    </form>
    <div style={{overflowX:'auto',marginTop:12}}>
      <table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}><thead><tr><th>#</th><th>Customer</th><th>Country</th><th>Score</th><th>Label / indicative stage</th><th>Budget</th><th>Signals explaining the score</th><th>Last activity</th><th>Next action</th></tr></thead><tbody>
        {buyers.map((x:any,i:number)=>{const sig=cleanSignals(x.signals);return <tr key={x.customer_id} style={{borderBottom:'1px solid #eee',verticalAlign:'top'}}>
          <td>{(pg-1)*limit+i+1}</td>
          <td><a href={'/admin/customer-history?customer='+x.customer_id}><b>{x.full_name||'Customer #'+x.customer_id}</b></a><br/><small>ID {x.customer_id} · {x.phone||'—'} · {Number(x.history_count||0)} history items</small></td>
          <td>{x.country||'—'}</td><td><b>{x.score}</b></td>
          <td>{x.label||'—'}<br/><small>{x.band} · {stageOf(x)}</small></td>
          <td>{money(x.budget_max)}</td>
          <td>{sig.length?sig.slice(0,4).map((s,j)=><div key={j}>• {s}</div>):'—'}<small>{x.summary||''}</small></td>
          <td>{dt(x.last_contact_at)}<br/><small>evaluated {dt(x.evaluated_at)}</small></td>
          <td>{x.next_action||'—'}</td>
        </tr>})}
        {!buyers.length ? <tr><td colSpan={9}>No eligible customers match these filters.</td></tr> : null}
      </tbody></table>
    </div>
    <div style={{display:'flex',gap:12,marginTop:12}}>{pg>1?<a href={qlink({page:pg-1})}>← Previous</a>:null}{pg<pages?<a href={qlink({page:pg+1})}>Next →</a>:null}</div>
    <p className="muted" style={{marginTop:14}}>Ranking is a recorded-signal estimate, not a claim about private thoughts. Purchases are never marked confirmed here; use the customer profile after reliable evidence or authorised staff confirmation. Customers with an opt-out are excluded. Read each score&apos;s supporting signals before acting. Existing full ranking: <a href="/admin/customer-data">Customer Data &amp; Reports</a>.</p>
  </main></AdminShell>;
}
