import {redirect} from 'next/navigation';
import AdminShell from '../../_components/AdminShell';
import {getAdminSession} from '../../../../lib/admin';
import {one,rows} from '../../../../lib/db';
import {ensureTurns} from '../../../../lib/turn-oversight';
import {workPolicy,ensureAgentControl} from '../../../../lib/agent-control';
import {ensureConversationState} from '../../../../lib/conversation-state';
import {ensureAgentEvents} from '../../../../lib/agent-events';
import {agentPlaybook} from '../../../../lib/agent-playbooks';
import {whatsappConfigured} from '../../../../lib/meta';
import {facebookConfigured} from '../../../../lib/facebook';
import {isAutomationPaused} from '../../../../lib/automation-pause';
export const dynamic='force-dynamic';
export default async function Page(){
  const admin=await getAdminSession();
  if(!admin)redirect('/admin/login');
  if(admin.role==='staff')redirect('/admin');
  await Promise.all([ensureTurns(),ensureAgentControl(),ensureConversationState(),ensureAgentEvents()]);
  const [stats,queue,events,roles,policy,paused,books,pipeline,attention]=await Promise.all([
    one<any>(`SELECT COUNT(*) total,SUM(d.status='accepted') accepted,SUM(d.status='uncertain') uncertain,
      ROUND(AVG(IF(d.status='accepted',TIMESTAMPDIFF(SECOND,m.created_at,d.updated_at),NULL))) seconds
      FROM sales_dispatch d JOIN messages m ON m.id=d.inbound_id WHERE d.updated_at>=NOW()-INTERVAL 24 HOUR`),
    one<any>(`SELECT COUNT(pending_ai_reply_at) queued,SUM(pending_ai_reply_at<NOW()-INTERVAL 1 MINUTE) overdue,
      SUM(paused_by='supervisor_wait') held FROM conversation_state`),
    rows<any>(`SELECT conversation_id,event_type,status,details,created_at FROM ai_agent_events WHERE event_type IN
      ('draft_prepared','draft_checked','draft_blocked','draft_decision','draft_rules_only','delivery_uncertain','draft_error')
      ORDER BY id DESC LIMIT 40`),
    rows<any>('SELECT agent,enabled FROM agent_control_settings ORDER BY agent'),workPolicy(),isAutomationPaused(),
    Promise.all((['work','supervisor','sales'] as const).map(a=>agentPlaybook(a).then(()=>true).catch(()=>false))),
    rows<any>('SELECT band,COUNT(*) n FROM customer_qualifications GROUP BY band ORDER BY n DESC'),
    rows<any>(`SELECT conversation_id,status FROM sales_dispatch WHERE status IN ('uncertain','rejected','delivery_failed') OR (status='sending' AND updated_at<NOW()-INTERVAL 5 MINUTE) ORDER BY updated_at DESC LIMIT 20`)
  ]);
  const metrics=[['Queued',queue?.queued],['Overdue by 60s',queue?.overdue],['Supervisor holds',queue?.held],['Accepted · 24h',stats?.accepted],['Average to acceptance',stats?.seconds==null?'—':stats.seconds+'s'],['Uncertain · 24h',stats?.uncertain]];
  return <AdminShell><main className="adminPage agentCenter">
    <a href="/admin/ai-agents/supervisor">← Supervisor</a>
    <h1>Reply oversight</h1>
    <p>WhatsApp and Messenger wait 60 seconds after the latest message. Acceptance measures the channel response, not customer delivery.</p>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(145px,1fr))',gap:12}}>
    {metrics.map(([k,v])=><section className="agentPanel" key={k}><small>{k}</small><h2>{v??0}</h2></section>)}</div>
    <section className="agentPanel"><h2>Review settings</h2>
    <p>{roles.map(r=>r.agent+' '+(Number(r.enabled)?'on':'off')).join(' · ')} · Background automation {paused?'paused':'enabled'}</p>
    <p>Work {policy.work_daily_cap}/day, {policy.work_cooldown_minutes} min cooldown · Supervisor {policy.supervisor_daily_cap}/day, {policy.supervisor_cooldown_minutes} min cooldown</p>
    <p>Playbooks {books.every(Boolean)?'loaded':'incomplete'} · Database connected</p>
    <p>Credential checks only · {Object.entries({WhatsApp:whatsappConfigured(),Messenger:facebookConfigured(),DeepSeek:!!process.env.DEEPSEEK_API_KEY}).map(([k,v])=>k+(v?' configured':' missing')).join(' · ')}</p>
    <p>Customer pipeline · {pipeline.map(r=>r.band+' '+r.n).join(' · ')||'No qualified customers yet'}</p>
    <a href="/admin/sales-inbox">Sales inbox</a> · <a href="/admin/ai-training">Review sales examples</a> · <a href="/admin/whatsapp-health">WhatsApp diagnostics</a>
    </section>
    <section className="agentPanel"><h2>Dispatches to check</h2>
    {attention.length?attention.map((x,i)=><p key={i}><a href={'/admin/whatsapp?focus='+x.conversation_id}>Chat #{x.conversation_id}</a> · {x.status}</p>):<p>No unresolved dispatches.</p>}
    </section>
    <section className="agentPanel"><h2>Recent reviews</h2>
    <p>Rules means local checks ran. Model decisions appear separately. Reload to refresh.</p>
    {events.map((e,i)=>{let d:any={};try{d=JSON.parse(e.details)||{}}catch{}
      return <div style={{padding:'12px 0',borderTop:'1px solid #ccd4df'}} key={i}>
        <strong><a href={'/admin/whatsapp?focus='+e.conversation_id}>Chat #{e.conversation_id}</a> · {String(e.event_type).replaceAll('_',' ')}</strong> · {e.status} · {new Date(e.created_at).toISOString().replace('T',' ').slice(0,19)} UTC
        <div>{[d.work&&'Work '+d.work,d.supervisor&&'Supervisor '+d.supervisor,d.reused&&'Draft reused',...(d.issues||[]),...(d.reasons||[])].filter(Boolean).join(' · ')}</div>
      </div>})}</section>
  </main></AdminShell>;
}
