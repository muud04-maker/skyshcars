'use client';
// Customer 360 and seven-day follow-up planning workspace.
import {useEffect,useState} from 'react';
import {CalendarClock,ChevronLeft,ChevronRight,MessageSquare,Search,UserRound,Pause,Play,Trash2,BrainCircuit} from 'lucide-react';
const stamp=(v:any)=>v ? new Date(v).toLocaleString():'Not recorded';
const value=(v:any)=>v===null||v===undefined||v===''?'Not recorded':String(v);
const readable=(v:any)=>String(v||'').replaceAll('_',' ');
export default function WorkCustomers({enabled,onChanged,countries=[]}:{enabled:boolean;onChanged:()=>void;countries?:{country:string;n:number;whatsapp?:number}[]}){
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[filter,setFilter]=useState('candidates'),[country,setCountry]=useState(''),[page,setPage]=useState(1);
  const [queue,setQueue]=useState<any>(null),[profile,setProfile]=useState<any>(null),[selected,setSelected]=useState<number|null>(null);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(''),[staffPlan,setStaffPlan]=useState('');
  const [messages,setMessages]=useState<any[]>([]),[nextMessage,setNextMessage]=useState<number|null>(null),[historyLoaded,setHistoryLoaded]=useState(false);
  const [initialCustomer,setInitialCustomer]=useState(0);
  async function fetchData(params:Record<string,string>){
    const r=await fetch('/api/admin/ai-agents?'+new URLSearchParams(params),{cache:'no-store'});const j=await r.json();if(!r.ok)throw new Error(j.error||'Unable to load data');return j;
  }
  async function refreshQueue(){setQueue(await fetchData({view:'queue',q:search,filter,country,page:String(page)}))}
  async function refreshProfile(id:number){const p=await fetchData({view:'customer',id:String(id)});setProfile(p);setStaffPlan(p.controls?.staff_plan||'')}
  useEffect(()=>{
    const params=new URLSearchParams(window.location.search);
    const wantedFilter=params.get('filter');
    const wantedCountry=params.get('country');
    const wantedCustomer=Number(params.get('customer')||0);
    if(wantedFilter&&['candidates','eligible','due','upcoming','all','directory','paused','excluded'].includes(wantedFilter))setFilter(wantedFilter);
    if(wantedCountry)setCountry(wantedCountry);
    if(Number.isSafeInteger(wantedCustomer)&&wantedCustomer>0)setInitialCustomer(wantedCustomer);
  },[]);
  useEffect(()=>{let alive=true;setQueue(null);fetchData({view:'queue',q:search,filter,country,page:String(page)}).then(x=>{if(alive)setQueue(x)}).catch(e=>{if(alive)setError(e.message)});return()=>{alive=false}},[search,filter,country,page]);
  // MySQL-only refresh: no AI request and no token cost.
  useEffect(()=>{
    const timer=window.setInterval(()=>{
      if(document.visibilityState!=='visible'||busy)return;
      fetchData({view:'queue',q:search,filter,country,page:String(page)}).then(setQueue).catch(()=>{});
      if(selected)Promise.all([
        fetchData({view:'customer',id:String(selected)}),
        fetchData({view:'customer_messages',id:String(selected),before:'0'}),
      ]).then(([nextProfile,latest])=>{
        setProfile(nextProfile);
        const fresh=latest.messages||[],freshIds=new Set(fresh.map((m:any)=>m.id));
        setMessages(old=>[...fresh,...old.filter(m=>!freshIds.has(m.id))]);
      }).catch(()=>{});
    },20000);
    return()=>window.clearInterval(timer);
  },[search,filter,country,page,selected,busy]);
  async function open(id:number){
    setSelected(id);setProfile(null);setMessages([]);setNextMessage(null);setHistoryLoaded(false);setError('');setBusy('profile and history');
    try{
      const [nextProfile,history]=await Promise.all([
        fetchData({view:'customer',id:String(id)}),
        fetchData({view:'customer_messages',id:String(id),before:'0'}),
      ]);
      setProfile(nextProfile);setStaffPlan(nextProfile.controls?.staff_plan||'');
      setMessages(history.messages||[]);setNextMessage(history.next||null);setHistoryLoaded(true);
    }catch(e:any){setError(e.message)}finally{setBusy('')}
  }
  useEffect(()=>{if(initialCustomer)void open(initialCustomer)},[initialCustomer]);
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
    if(!selected||busy)return;setBusy('older customer history');setError('');
    try{const result=await fetchData({view:'customer_messages',id:String(selected),before:String(nextMessage||0)});setMessages(old=>[...old,...result.messages]);setNextMessage(result.next);setHistoryLoaded(true)}
    catch(e:any){setError(e.message)}finally{setBusy('')}
  }
  async function prepareCandidates(){
    if(busy)return;setBusy('prepare candidates');setError('');setNotice('');
    try{
      const r=await fetch('/api/admin/ai-agents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'prepare_candidates'})});
      const j=await r.json();if(!r.ok)throw new Error(j.error||'Could not prepare candidates');
      setNotice(`Evaluated ${j.rated||0} customer histories. ${j.created||0} draft(s), ${j.autoApproved||0} automatically approved by Supervisor rules; no customer was contacted.`);
      await refreshQueue();onChanged();
    }catch(e:any){setError(e.message||'Could not prepare candidates')}finally{setBusy('')}
  }
  const d=profile?.detail,p=profile?.plan,c=profile?.controls;
  return <section className="agentPanel workCustomers">
    <div className="agentSectionHead"><div><h2><CalendarClock size={20}/> Customer candidates, countries &amp; history</h2><p>Customers are ranked by deterministic purchase-priority evidence from their full recorded history. Country is resolved from international phone metadata, conversation history or website location; WhatsApp consent remains a separate send check.</p></div><div className="agentActions"><button className="agentButton" disabled={!!busy||!enabled} onClick={()=>void prepareCandidates()}><BrainCircuit size={15}/> Prepare candidate list</button><button className="agentButton secondary" disabled={!!busy} onClick={()=>void refreshQueue().catch(e=>setError(e.message))}>Refresh list</button></div></div>
    {error&&<p className="agentAlert error" role="alert">{error}</p>}
    {notice&&<p className="agentAlert success" role="status">{notice}</p>}
    {busy&&<p className="agentAlert" role="status">Working… {readable(busy)}</p>}
    <form className="workFilters" onSubmit={e=>{e.preventDefault();setPage(1);setSearch(query)}}>
      <label>Search customers<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, phone, country or customer ID"/></label><button className="agentButton" type="submit"><Search size={15}/> Search</button>
      <label>Customer country<select value={country} onChange={e=>{setCountry(e.target.value);setPage(1)}}><option value="">All countries</option>{countries.map(item=><option key={item.country} value={item.country}>{item.country} ({item.n})</option>)}</select></label>
      <label>Show<select value={filter} onChange={e=>{setFilter(e.target.value);setPage(1)}}><option value="candidates">Customer candidates</option><option value="eligible">Contact-eligible</option><option value="due">Due now</option><option value="upcoming">Upcoming eligible</option><option value="all">All WhatsApp customers</option><option value="directory">All channels directory</option><option value="paused">Paused</option><option value="excluded">Removed from queue</option></select></label>
    </form>
    <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Customer / country</th><th>Purchase priority</th><th>What they want / next action</th><th>Next contact / history</th><th>Contact status</th><th>Controls</th></tr></thead><tbody>
      {queue?.list.map((r:any)=><tr key={r.customer_id}><td><button className="workLink" disabled={!!busy} onClick={()=>void open(r.customer_id)}>{r.full_name||'Customer #'+r.customer_id}</button><small>{r.phone||'No phone'} · {r.country||'Country unknown'} · {r.language||'Language unknown'}</small>{r.last_message&&<small>Latest message: {String(r.last_message).slice(0,130)}</small>}</td>
      <td><span className={'agentState '+(Number(r.priority_score)>=75?'on':Number(r.priority_score)>=50?'':'off')}>{r.priority_score==null?'Not rated':`${r.priority_score}/100 · ${r.priority_label}`}</span><small>{Number(r.wants_to_buy)?'Wants to buy now / warm buyer':'Not classified as buying now'}{r.priority_summary?' — '+r.priority_summary:''}</small></td>
      <td><b>{r.want_summary||'Vehicle need not identified yet'}</b><small>{r.priority_next_action||r.template||'Run Prepare candidate list to evaluate the full history.'}</small></td>
      <td><b>{r.status==='profile'?'History available':r.block?'Blocked by send rule':r.next&&r.next<=r.now?'Seven-day contact window reached':stamp(r.next)}</b><small>History evaluated: {r.history_count||0} messages<br/>Last contact: {stamp(r.last_activity)}</small></td>
      <td><span className={'agentState '+(r.followup_status==='approved'?'on':r.status==='profile'?'on':r.block?'off':'')}>{r.status==='profile'?readable(r.state):r.followup_status?readable(r.followup_status):r.block?'Blocked / not sent':'Qualified'}</span><small>{r.status==='profile'?'Country, buying intent and contact permission are shown in the profile.':r.block||r.template||'Verified for message preparation'}</small></td>
      <td><div className="agentActions"><button className="agentButton secondary" disabled={!!busy} onClick={()=>void open(r.customer_id)}><UserRound size={14}/> Profile</button>
      {r.followup_id&&r.followup_status==='approved'&&<button className="agentButton" disabled={!!busy||!enabled||!!r.block||(r.next&&Number(r.next)>Number(r.now))} onClick={()=>void act('send_followup',Number(r.followup_id),{},'Send the approved WhatsApp template to this customer now?')}><MessageSquare size={14}/> Send message</button>}
      {r.status==='unplanned'&&!r.block&&<button className="agentButton secondary" disabled={!!busy||!enabled} onClick={()=>void act('prepare_customer',r.customer_id)}>Prepare</button>}
      {r.state==='active'?<><button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',r.customer_id,{state:'paused'},'Pause all Work Agent contact for this customer? Current drafts and approvals will be cancelled.') }><Pause size={14}/> Pause</button><button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',r.customer_id,{state:'excluded'},'Remove from the candidate queue? The customer history will be preserved.') }><Trash2 size={14}/> Remove</button></>:<button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',r.customer_id,{state:'active'},'Resume Work Agent planning? Any restored drafts require new approval.') }><Play size={14}/> Resume</button>}</div></td></tr>)}
      {!queue?.list.length&&<tr><td colSpan={6}>{queue?'No matching customers.':'Loading customer queue…'}</td></tr>}
    </tbody></table></div>
    <div className="workPagination"><span>{queue?.total??'—'} matching customers · Page {page}</span><div className="agentActions"><button className="agentButton secondary" disabled={page===1||!!busy} onClick={()=>setPage(x=>x-1)}><ChevronLeft size={15}/> Previous</button><button className="agentButton secondary" disabled={!queue||page*queue.limit>=queue.total||!!busy} onClick={()=>setPage(x=>x+1)}>Next <ChevronRight size={15}/></button></div></div>
    {selected&&<section className="workProfile"><div className="agentSectionHead"><div><h2><UserRound size={20}/> {d?.customer?.full_name||'Customer #'+selected}</h2><p>Customer 360 · existing business records, not invented facts.</p></div><button className="agentButton secondary" onClick={()=>{setSelected(null);setProfile(null)}}>Close profile</button></div>
    {!d?<p>Loading customer profile…</p>:<>
      <div className="workInfoGrid">
        {Object.entries({Phone:d.customer.phone,WhatsApp:d.customer.whatsapp_id,Email:d.customer.email,Country:d.customer.country,'Country source':d.customer.country_source?`${readable(d.customer.country_source)}${d.customer.country_confidence!=null?` · ${Math.round(Number(d.customer.country_confidence)*100)}%`:''}`:'Not recorded',Language:d.customer.preferred_language,'Purchase score':profile.qualification?`${profile.qualification.score}/100 · ${profile.qualification.label}`:'Not evaluated','Purchase evidence':profile.qualification?.summary,'History evaluated':profile.qualification?`${profile.qualification.history_count} messages`:'Not evaluated','Assigned staff':d.customer.assigned_staff,'Needs staff':d.needs_staff_reason||(d.needs_staff?'Yes':'No'),'First contact':stamp(d.stats.first_contact),'Last contact':stamp(d.stats.last_contact),'Next eligible follow-up':p.next?stamp(p.next):'Not eligible yet','Message count':d.stats.message_count,'AI replies':d.stats.ai_count,'Staff replies':d.stats.staff_count,'Sales stage':readable(p.stage),'Work contact':c.contact_state,'Recommended next action':p.action}).map(([k,v])=><div key={k}><small>{k}</small><b>{value(v)}</b></div>)}
      </div>
      <div className="workPlanGrid"><div className="agentTemplate"><h3>Next action</h3><p>{p.action}</p><b>{p.blocked|| (p.due?'Eligible now':'Wait until the due time')}</b><p>Earliest contact: {stamp(p.next)}</p><p>Before due: verify the interest, quote, stock and consent. Prepare the message and review its language; do not send.</p><p>After reply: Sales AI handles normal inbound messages; Work Agent reassesses this plan and the seven-day inactivity clock resets.</p><div className="agentActions"><button className="agentButton" disabled={!!busy||!enabled||!!p.blocked} onClick={()=>void act('prepare_customer',selected)}>Prepare draft</button>{c.contact_state==='active'?<button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',selected,{state:'paused'},'Pause Work Agent contact?')}>Pause contact</button>:<button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('contact_state',selected,{state:'active'},'Resume planning? New approval required.')}>Resume contact</button>}</div></div>
      <div className="agentTemplate"><h3>Exact outbound template</h3>{p.template?<><b>{p.template.name} · {p.template.language}</b><p>{p.template.body}</p><small>Must match an approved Meta template. No free-form AI-generated text is sent.</small></>:<p>No approved template configured. Sending is disabled.</p>}</div>
      </div>
      <div className="workPlanGrid"><div><h3>Internal staff plan</h3><textarea value={staffPlan} maxLength={2500} onChange={e=>setStaffPlan(e.target.value)} placeholder="How should Sales AI handle this customer? This human-reviewed plan is scoped to this customer only."/><button className="agentButton secondary" disabled={!!busy} onClick={()=>void act('staff_plan',selected,{body:staffPlan})}>Save plan</button></div><div><h3>Work Agent AI handling advice</h3>{p.ai_stale&&<p className="agentAlert">Previous plan is stale — customer engagement changed.</p>}<p className="workPre">{c.ai_plan||'No AI plan yet. Generate advice using the customer’s recorded business context.'}</p><button className="agentButton secondary" disabled={!enabled||!!busy} onClick={()=>void act('customer_analysis',selected,{})}><BrainCircuit size={15}/> Generate AI plan</button></div></div>
      <details open={Boolean(profile.active_commands?.length)}><summary>Active Work, Supervisor and Human commands for this customer ({profile.active_commands?.length || 0})</summary>
        <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Command / authority</th><th>Instruction</th><th>Reason / priority</th><th>Applied / verified</th></tr></thead>
          <tbody>{(profile.active_commands || []).map((command: any) => <tr key={command.id}>
            <td><b>CMD-{String(command.id).padStart(5, '0')}</b><small>{readable(command.authority_level || command.source)} · {command.scope_type}</small></td>
            <td>{command.body}</td><td>{command.reason || 'Operating instruction'}<small>Priority {command.priority}/100</small></td>
            <td>{command.applied_at ? 'Applied ' + stamp(command.applied_at) : 'Waiting for next relevant reply'}<small>{command.verification_result || ''}</small></td>
          </tr>)}{!profile.active_commands?.length && <tr><td colSpan={4}>No customer-specific or global command is currently active.</td></tr>}</tbody>
        </table></div>
      </details>
      <details open><summary>Current vehicle, preferences and learned facts</summary>
      <p>{d.current_interest?[d.current_interest.model_year,d.current_interest.brand,d.current_interest.model,d.current_interest.stock_no].filter(Boolean).join(' · '):'No current vehicle is recorded.'}</p>
      <p>{d.memory?.summary||'No stored AI customer summary.'}</p>
      <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Fact</th><th>Recorded value</th><th>Source</th></tr></thead><tbody>{d.facts.map((f:any,i:number)=><tr key={i}><td>{f.fact_key}</td><td>{f.fact_value}</td><td>{f.source}</td></tr>)}{!d.facts.length&&<tr><td colSpan={3}>No structured facts.</td></tr>}</tbody></table></div></details>
      <details><summary>Recorded notes and vehicles discussed</summary><p>{d.customer.notes||'No customer note recorded.'}</p><div className="workTimeline">{d.notes.map((n:any,i:number)=><article key={i}><b>Staff note</b><small>{stamp(n.created_at)} · {n.created_by||'Staff'}</small><p>{n.note||n.body||n.text||'Note details unavailable'}</p></article>)}</div><ul>{d.vehicles_discussed.map((v:any,i:number)=><li key={i}>{[v.model_year,v.brand,v.model,v.stock_no].filter(Boolean).join(' · ')}</li>)}</ul></details>
      <details><summary>Quotes and shipments</summary><div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Quote</th><th>Stock</th><th>Total USD</th><th>Status</th></tr></thead><tbody>{d.quotes.map((q:any)=><tr key={q.id}><td>{q.reference}</td><td>{q.stock_no||'—'}</td><td>{value(q.quoted_total_usd)}</td><td>{q.status}</td></tr>)}</tbody></table></div>
      <p>{profile.shipments===null?'Shipment records unavailable.':profile.shipments.length?profile.shipments.map((s:any)=>s.tracking_reference+' · '+readable(s.current_status)+' · ETA '+value(s.eta)).join('\n'):'No recorded shipments.'}</p></details>
      <details open><summary>Direct customer, Sales AI and staff chat history ({messages.length} newest messages loaded)</summary><p>The latest messages load automatically from MySQL when this profile opens. Use the button to page farther back through the full recorded history.</p><div className="workTimeline">{messages.map((m:any)=><article key={m.id}><b>{m.sender} · {m.direction}</b><small>{stamp(m.created_at)} · {m.channel} · {m.delivery_status||'No delivery status'}</small><p>{m.body||'['+m.message_type+']'}</p></article>)}</div>{(!historyLoaded||nextMessage)&&<button className="agentButton secondary" disabled={!!busy} onClick={()=>void loadMessages()}>{historyLoaded?'Load older messages':'Loading chat history'}</button>}{historyLoaded&&!nextMessage&&<p>End of recorded direct messages.</p>}</details>
      <details open><summary>Unified customer history ({profile.timeline.length} recent events, newest first)</summary><p>Includes customer, AI and staff interactions, notes and system events. <a href={'/admin/customer-history?customer='+selected}>Open the original Customer History workspace</a> for further inspection.</p><div className="workTimeline">{profile.timeline.map((e:any,i:number)=><article key={i}><b>{e.title||e.kind}</b><small>{stamp(e.at)} · {e.channel||e.kind} · {e.sender||''}</small>{e.body&&<p>{e.body}</p>}</article>)}</div></details>
    </>}
    </section>}
  </section>
}
