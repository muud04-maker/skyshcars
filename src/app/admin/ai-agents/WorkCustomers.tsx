'use client';
// Customer 360 and seven-day follow-up planning workspace.
import {useEffect,useState} from 'react';
import {CalendarClock,ChevronLeft,ChevronRight,MessageSquare,Search,UserRound,Pause,Play,Trash2,BrainCircuit} from 'lucide-react';
const stamp=(v:any)=>v ? new Date(v).toLocaleString():'Not recorded';
const value=(v:any)=>v===null||v===undefined||v===''?'Not recorded':String(v);
const readable=(v:any)=>String(v||'').replaceAll('_',' ');
export default function WorkCustomers({enabled,onChanged}:{enabled:boolean;onChanged:()=>void}){
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[filter,setFilter]=useState('next'),[page,setPage]=useState(1);
  const [queue,setQueue]=useState<any>(null),[profile,setProfile]=useState<any>(null),[selected,setSelected]=useState<number|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(''),[staffPlan,setStaffPlan]=useState('');
  const [messages,setMessages]=useState<any[]>([]),[nextMessage,setNextMessage]=useState<number|null>(null),[historyLoaded,setHistoryLoaded]=useState(false);
  async function fetchData(params:Record<string,string>){
    const r=await fetch('/api/admin/ai-agents?'+new URLSearchParams(params),{cache:'no-store'});const j=await r.json();if(!r.ok)throw new Error(j.error||'Unable to load data');return j;
  }
  async function refreshQueue(){setQueue(await fetchData({view:'queue',q:search,filter,page:String(page)}))}
  async function refreshProfile(id:number){const p=await fetchData({view:'customer',id:String(id)});setProfile(p);setStaffPlan(p.controls?.staff_plan||'')}
  useEffect(()=>{let alive=true;setQueue(null);fetchData({view:'queue',q:search,filter,page:String(page)}).then(x=>{if(alive)setQueue(x)}).catch(e=>{if(alive)setError(e.message)});return()=>{alive=false}},[search,filter,page]);
  async function open(id:number){setSelected(id);setProfile(null);setMessages([]);setNextMessage(null);setHistoryLoaded(false);setError('');setBusy('profile');try{await refreshProfile(id)}catch(e:any){setError(e.message)}finally{setBusy('')}}
  async function act(action:string,id:number,payload:any={},confirmation?:string){
    if(busy||confirmation&&!window.confirm(confirmation))return;
    setBusy(action);setError('');
    try{
      const r=await fetch('/api/admin/ai-agents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id,...payload})});
      const j=await r.json();if(!r.ok)throw new Error(j.error||'Action failed');
      await refreshQueue();if(selected)await refreshProfile(selected);onChanged();
    }catch(e:any){setError(e.message||'Action failed')}finally{setBusy('')}
  }
  async function loadMessages(){
    if(!selected||busy)return;setBusy('customer history');setError('');
    try{const result=await fetchData({view:'customer_messages',id:String(selected),before:String(nextMessage||0)});setMessages(old=>[...old,...result.messages]);setNextMessage(result.next);setHistoryLoaded(true)}
    catch(e:any){setError(e.message)}finally{setBusy('')}
  }
  const d=profile?.detail,p=profile?.plan,c=profile?.controls;
  return <section className="agentPanel workCustomers">
    <div className="agentSectionHead"><div><h2><CalendarClock size={20}/> Customer planning & next contact</h2><p>One row per customer, ordered by earliest eligible contact time. Plans can be prepared before day seven; actual outreach remains restricted.</p></div><button className="agentButton secondary" disabled={!!busy} onClick={()=>void refreshQueue().catch(e=>setError(e.message))}>Refresh queue</button></div>
    {error&&<p className="agentAlert error" role="alert">{error}</p>}
    {busy&&<p className="agentAlert" role="status">Working… {readable(busy)}</p>}
    <form className="workFilters" onSubmit={e=>{e.preventDefault();setPage(1);setSearch(query)}}>
      <label>Search customers<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, phone or customer ID"/></label><button className="agentButton" type="submit"><Search size={15}/> Search</button>
      <label>Show<select value={filter} onChange={e=>{setFilter(e.target.value);setPage(1)}}><option value="next">Next candidates</option><option value="due">Due now</option><option value="upcoming">Upcoming (before day 7)</option><option value="all">All WhatsApp customers</option><option value="directory">All customers · every channel</option><option value="paused">Paused</option><option value="excluded">Removed from queue</option></select></label>
    </form>
    <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Customer</th><th>Next contact</th><th>Proposed message</th><th>Contact status</th><th>Controls</th></tr></thead><tbody>
      {queue?.list.map((r:any)=><tr key={r.customer_id}><td><button className="workLink" disabled={!!busy} onClick={()=>void open(r.customer_id)}>{r.full_name||'Customer #'+r.customer_id}</button><small>{r.phone} · {r.country||'Country unknown'} · {r.language||'Language unknown'}</small></td>
      <td><b>{r.block?'On hold':r.next&&r.next<=r.now?'Due now':stamp(r.next)}</b><small>Earliest: {stamp(r.next)}<br/>Last contact: {stamp(r.last_activity)}</small></td>
      <td>{r.kind==='review'?'Review request':'Follow-up'}<small>{r.status==='profile'?'Select Profile to see contact eligibility.':r.template||'No approved template configured'}</small></td>
      <td><span className={'agentState '+(r.block?'off':'on')}>{r.block?'Blocked / paused':readable(r.status)}</span><small>{r.block||'Rechecked before sending'}</small></td>
      <td><div className="agentActions"><button className="agentButton secondary" disabled={!!busy} onClick={()=>void open(r.customer_id)}><UserRound size={14}/> Profile</button>
      {r.status==='unplanned'&&!r.block&&<button className="agentButton secondary" disabled={!!busy||!enabled} onClick={()=>void act('prepare_customer',r.customer_id)}>Prepare</button>}
      {r.state==='active'?<><button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',r.customer_id,{state:'paused'},'Pause all Work Agent contact for this customer? Current drafts and approvals will be cancelled.') }><Pause size={14}/> Pause</button><button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',r.customer_id,{state:'excluded'},'Remove from the candidate queue? The customer history will be preserved.') }><Trash2 size={14}/> Remove</button></>:<button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',r.customer_id,{state:'active'},'Resume Work Agent planning? Any restored drafts require new approval.') }><Play size={14}/> Resume</button>}</div></td></tr>)}
      {!queue?.list.length&&<tr><td colSpan={5}>{queue?'No matching customers.':'Loading customer queue…'}</td></tr>}
    </tbody></table></div>
    <div className="workPagination"><span>{queue?.total??'—'} matching customers · Page {page}</span><div className="agentActions"><button className="agentButton secondary" disabled={page===1||!!busy} onClick={()=>setPage(x=>x-1)}><ChevronLeft size={15}/> Previous</button><button className="agentButton secondary" disabled={!queue||page*queue.limit>=queue.total||!!busy} onClick={()=>setPage(x=>x+1)}>Next <ChevronRight size={15}/></button></div></div>
    {selected&&<section className="workProfile"><div className="agentSectionHead"><div><h2><UserRound size={20}/> {d?.customer?.full_name||'Customer #'+selected}</h2><p>Customer 360 · existing business records, not invented facts.</p></div><button className="agentButton secondary" onClick={()=>{setSelected(null);setProfile(null)}}>Close profile</button></div>
    {!d?<p>Loading customer profile…</p>:<>
      <div className="workInfoGrid">
        {Object.entries({Phone:d.customer.phone,WhatsApp:d.customer.whatsapp_id,Email:d.customer.email,Country:d.customer.country,Language:d.customer.preferred_language,'Assigned staff':d.customer.assigned_staff,'First contact':stamp(d.stats.first_contact),'Last contact':stamp(d.stats.last_contact),'Message count':d.stats.message_count,'AI replies':d.stats.ai_count,'Staff replies':d.stats.staff_count,'Sales stage':readable(p.stage),'Work contact':c.contact_state}).map(([k,v])=><div key={k}><small>{k}</small><b>{value(v)}</b></div>)}
      </div>
      <div className="workPlanGrid"><div className="agentTemplate"><h3>Next action</h3><p>{p.action}</p><b>{p.blocked|| (p.due?'Eligible now':'Wait until the due time')}</b><p>Earliest contact: {stamp(p.next)}</p><p>Before due: verify the interest, quote, stock and consent. Prepare the message and review its language; do not send.</p><p>After reply: Sales AI handles normal inbound messages; Work Agent reassesses this plan and the seven-day inactivity clock resets.</p><div className="agentActions"><button className="agentButton" disabled={!!busy||!enabled||!!p.blocked} onClick={()=>void act('prepare_customer',selected)}>Prepare draft</button>{c.contact_state==='active'?<button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',selected,{state:'paused'},'Pause Work Agent contact?')}>Pause contact</button>:<button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',selected,{state:'active'},'Resume planning? New approval required.')}>Resume contact</button>}</div></div>
      <div className="agentTemplate"><h3>Exact outbound template</h3>{p.template?<><b>{p.template.name} · {p.template.language}</b><p>{p.template.body}</p><small>Must match an approved Meta template. No free-form AI-generated text is sent.</small></>:<p>No approved template configured. Sending is disabled.</p>}</div>
      </div>
      <div className="workPlanGrid"><div><h3>Internal staff plan</h3><textarea value={staffPlan} maxLength={2500} onChange={e=>setStaffPlan(e.target.value)} placeholder="How should Sales AI handle this customer? This human-reviewed plan is scoped to this customer only."/><button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('staff_plan',selected,{body:staffPlan})}>Save plan</button></div><div><h3>Work Agent AI handling advice</h3>{p.ai_stale&&<p className="agentAlert">Previous plan is stale — customer engagement changed.</p>}<p className="workPre">{c.ai_plan||'No AI plan yet. Generate advice using the customer’s recorded business context.'}</p><button className="agentButton secondary" disabled={!enabled||!!busy} onClick={()=>void act('customer_analysis',selected,{})}><BrainCircuit size={15}/> Generate AI plan</button></div></div>
      <details open><summary>Current vehicle, preferences and learned facts</summary>
      <p>{d.current_interest?[d.current_interest.model_year,d.current_interest.brand,d.current_interest.model,d.current_interest.stock_no].filter(Boolean).join(' · '):'No current vehicle is recorded.'}</p>
      <p>{d.memory?.summary||'No stored AI customer summary.'}</p>
      <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Fact</th><th>Recorded value</th><th>Source</th></tr></thead><tbody>{d.facts.map((f:any,i:number)=><tr key={i}><td>{f.fact_key}</td><td>{f.fact_value}</td><td>{f.source}</td></tr>)}{!d.facts.length&&<tr><td colSpan={3}>No structured facts.</td></tr>}</tbody></table></div></details>
      <details><summary>Recorded notes and vehicles discussed</summary><p>{d.customer.notes||'No customer note recorded.'}</p><div className="workTimeline">{d.notes.map((n:any,i:number)=><article key={i}><b>Staff note</b><small>{stamp(n.created_at)} · {n.created_by||'Staff'}</small><p>{n.note||n.body||n.text||'Note details unavailable'}</p></article>)}</div><ul>{d.vehicles_discussed.map((v:any,i:number)=><li key={i}>{[v.model_year,v.brand,v.model,v.stock_no].filter(Boolean).join(' · ')}</li>)}</ul></details>
      <details><summary>Quotes and shipments</summary><div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Quote</th><th>Stock</th><th>Total USD</th><th>Status</th></tr></thead><tbody>{d.quotes.map((q:any)=><tr key={q.id}><td>{q.reference}</td><td>{q.stock_no||'—'}</td><td>{value(q.quoted_total_usd)}</td><td>{q.status}</td></tr>)}</tbody></table></div>
      <p>{profile.shipments===null?'Shipment records unavailable.':profile.shipments.length?profile.shipments.map((s:any)=>s.tracking_reference+' · '+readable(s.current_status)+' · ETA '+value(s.eta)).join('\n'):'No recorded shipments.'}</p></details>
      <details><summary>All direct chat messages (paginated)</summary><p>Read the original customer, Sales AI and staff messages from all direct channels.</p><div className="workTimeline">{messages.map((m:any)=><article key={m.id}><b>{m.sender} · {m.direction}</b><small>{stamp(m.created_at)} · {m.channel} · {m.delivery_status||'No delivery status'}</small><p>{m.body||'['+m.message_type+']'}</p></article>)}</div>{(!historyLoaded||nextMessage)&&<button className="agentButton secondary" disabled={!!busy} onClick={()=>void loadMessages()}>{historyLoaded?'Load older messages':'Load full chat history'}</button>}{historyLoaded&&!nextMessage&&<p>End of recorded direct messages.</p>}</details>
      <details><summary>Recent unified customer timeline ({profile.timeline.length} events, up to 200)</summary><p>Includes customer, AI and staff interactions, notes and system events. <a href="/admin/customer-history">Open the original Customer History workspace</a> for further inspection.</p><div className="workTimeline">{profile.timeline.map((e:any,i:number)=><article key={i}><b>{e.title||e.kind}</b><small>{stamp(e.at)} · {e.channel||e.kind} · {e.sender||''}</small>{e.body&&<p>{e.body}</p>}</article>)}</div></details>
    </>}
    </section>}
  </section>
}
