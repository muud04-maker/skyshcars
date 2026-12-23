'use client';

import { useEffect, useState } from 'react';
import {
  Activity, Bot, BrainCircuit, CheckCircle2, ChevronRight, ClipboardList, Flag, Globe2,
  MessageSquare, Pencil, Power, RefreshCw, Send, ShieldCheck,
} from 'lucide-react';
import WorkCustomers from './WorkCustomers';
import DailyHighlights from './DailyHighlights';
import AgentWorkflowPanel from './AgentWorkflowPanel';
import './agents.css';

type Role = 'sales' | 'work' | 'supervisor';

const ROLES: Record<Role, { name: string; description: string; rank: string; icon: any }> = {
  sales: {
    name: 'Sales AI',
    description: 'Existing website and WhatsApp sales assistant. It receives approved guidance and handles customer conversations.',
    rank: 'Customer-facing assistant',
    icon: MessageSquare,
  },
  work: {
    name: 'Work Agent AI',
    description: 'Independently reviews Sales, can activate safe Sales-only instructions, manages customer qualification, and escalates conflicts.',
    rank: 'Reports to Supervisor AI',
    icon: Bot,
  },
  supervisor: {
    name: 'Supervisor AI',
    description: 'Highest AI authority. It governs Work Agent, audits Sales AI, and its directives activate immediately within safety rules.',
    rank: 'Highest AI authority',
    icon: ShieldCheck,
  },
};

const LABELS: Record<string, string> = {
  availableVehicles: 'Available vehicles', availableWithoutPrice: 'Missing selling price',
  availableWithoutApprovedPhoto: 'No approved photo', customers: 'Customers', optedInCustomers: 'Opted-in customers',
  leads7d: 'Leads - last 7 days', quotes7d: 'Quotes - last 7 days', completedShipments: 'Completed shipments',
  whatsappInbound7d: 'WhatsApp inbound - 7 days', waitingChats: 'Chats awaiting reply',
  aiFailedMessages7d: 'Failed AI messages - 7 days', salesAiReplies7d: 'Sales AI replies - 7 days',
  staffAttention: 'Needs staff attention', aiErrors7d: 'AI failures - 7 days', correctionsPending: 'Pending corrections',
  followupsDraft: 'Follow-up drafts', followupsApproved: 'Approved follow-ups',
  followupsAccepted: 'Accepted by Meta', followupsAttention: 'Delivery needs attention',
};

const PERFORMANCE_LABELS: Record<string, string> = {
  replyVolume7d: 'Replies - 7 days', replyFailures7d: 'Reply failures - 7 days', repeatedReplies7d: 'Repeated replies - 7 days',
  humanTakeovers: 'Human takeovers', engagements7d: 'Customer engagements - 7 days',
  correctiveCommandsReceived: 'Corrective commands received', commandsApplied: 'Commands applied',
  customersAnalyzed: 'Customers analyzed', salesMistakesDetected: 'Sales mistakes detected',
  correctionsIssued: 'Corrections issued', correctionsVerified: 'Corrections verified',
  highPriorityCustomers: 'High-priority customers', candidatesPrepared: 'Candidates prepared',
  escalationsToSupervisor: 'Escalations to Supervisor', reviews: 'Agent reviews completed',
  commandsIssued: 'Commands issued', incorrectDecisionsPrevented: 'Incorrect decisions prevented',
  workCorrections: 'Work Agent corrections', humanApprovalRequests: 'Human approval requests',
  successfulInterventions: 'Successful interventions', unsuccessfulInterventions: 'Failed interventions',
  repeatedFailuresDetected: 'Repeated failures detected',
};

const COMMAND_KINDS: Record<string, string> = {
  owner_command: 'Administrator command',
  supervisor_directive: 'Supervisor direct command - active immediately',
  work_command: 'Work direct command to Sales - active immediately',
  work_recommendation: 'Work Agent recommendation',
  sales_recommendation: 'Sales AI recommendation',
  escalation_report: 'Report to higher authority',
  recommendation: 'Recommendation',
  instruction: 'Instruction',
};

const roleName = (agent: string) => agent === 'owner' ? 'Human Admin' : ROLES[agent as Role]?.name || 'Administrator';
const readableAuthority = (value: string) => String(value || 'work').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
const pretty = (value: any) => value === null || value === undefined ? 'Unavailable' : Number(value).toLocaleString();
const stamp = (value: string) => value ? new Date(value).toLocaleString() : 'Not recorded';

export default function AgentDashboard({ view }: { view: Role }) {
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [question, setQuestion] = useState('');
  const [command, setCommand] = useState('');
  const [target, setTarget] = useState<Role>(view);
  const [scopeType, setScopeType] = useState<'global' | 'customer' | 'conversation'>('global');
  const [scopeCustomerId, setScopeCustomerId] = useState('');
  const [scopeConversationId, setScopeConversationId] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editBody, setEditBody] = useState('');
  const [limitDraft, setLimitDraft] = useState({ work_cooldown_minutes: '5', work_daily_cap: '12', supervisor_cooldown_minutes: '10', supervisor_daily_cap: '6' });

  async function load() {
    try {
      const response = await fetch('/api/admin/ai-agents', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to load workspace');
      setData(result);
      const lp = result.policy || {};
      setLimitDraft({ work_cooldown_minutes: String(lp.work_cooldown_minutes ?? 5), work_daily_cap: String(lp.work_daily_cap ?? 12), supervisor_cooldown_minutes: String(lp.supervisor_cooldown_minutes ?? 10), supervisor_daily_cap: String(lp.supervisor_daily_cap ?? 6) });
    } catch (e: any) {
      setError(e.message || 'Unable to load workspace');
    }
  }

  useEffect(() => { void load(); }, []);

  async function act(action: string, payload: any = {}, confirmText?: string) {
    if (busy || (confirmText && !window.confirm(confirmText))) return;
    setBusy(action); setError(''); setNotice('');
    try {
      const response = await fetch('/api/admin/ai-agents', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Action failed');
      if (action === 'analyze') setNotice(`Analysis #${result.id} completed and saved in Analysis history.${view === 'supervisor' ? ' Supervisor directives are active immediately.' : ' Recommendations still require approval.'}`);
      else if (action === 'scan' || action === 'prepare_candidates') setNotice(`Rated ${result.rated || 0} customers; ${result.created} draft(s), ${result.autoApproved || 0} Supervisor auto-approved, ${result.skipped} skipped. No message was sent without consent and template checks.`);
      else if (action === 'send_followup') setNotice('Meta accepted the message; delivery is not yet confirmed.');
      else if (action === 'command') setNotice(payload.source === 'supervisor' ? 'Supervisor command activated immediately.' : 'Administrator instruction activated.');
      else if (action === 'update_guidance') setNotice('Instruction updated and active.');
      else if (action === 'report_guidance') setNotice(`Report #${result.id} sent to the higher authority.`);
      else if (action === 'update_knowledge_link') setNotice(`Verified knowledge updated to version ${result.version} and active.`);
      else setNotice('Action completed.');
      if (action === 'command') { setCommand(''); setScopeCustomerId(''); setScopeConversationId(''); }
      if (action === 'update_guidance') { setEditingId(null); setEditBody(''); }
    } catch (e: any) {
      setError(e.message || 'Action failed');
    } finally {
      await load();
      setBusy('');
    }
  }

  async function reportCommand(item: any) {
    const destination = item.source === 'supervisor' ? 'Human Admin' : 'Supervisor AI';
    const note = window.prompt(`What should ${destination} review about this command?`, `Please review command #${item.id} and its evidence.`);
    if (!note?.trim()) return;
    await act('report_guidance', { id: item.id, body: note.trim() });
  }
  async function verifyCommand(item: any) {
    const result = window.prompt(`What verified execution result should be recorded for command #${item.id}?`, item.verification_result || 'Reply sent and verified in the conversation.');
    if (!result?.trim()) return;
    await act('verify_guidance', { id: item.id, body: result.trim() });
  }
  async function supersedeCommand(item: any) {
    const reason = window.prompt(`Why is command #${item.id} being superseded?`, 'Superseded by a newer higher-authority instruction.');
    if (!reason?.trim()) return;
    await act('supersede_guidance', { id: item.id, body: reason.trim() });
  }

  const metric = data?.facts?.metrics || {};
  const isActive = (role: Role) => Boolean(Number(data?.settings?.find((item: any) => item.agent === role)?.enabled));
  // Supervisor is the highest AI workspace and must see every subordinate report and command.
  const runs = (data?.runs || []).filter((run: any) => view === 'supervisor' || run.agent === view);
  const guidance = (data?.guidance || []).filter((item: any) => view === 'supervisor' || item.target === view || item.source === view);
  const pending = guidance.filter((item: any) => item.status === 'pending');
  const countries = data?.customerCountries || [];
  const performance = data?.performance?.[view] || {};
  const cards = view === 'work'
    ? ['availableVehicles', 'availableWithoutPrice', 'availableWithoutApprovedPhoto', 'customers', 'followupsDraft', 'followupsApproved', 'followupsAccepted', 'followupsAttention']
    : view === 'sales'
      ? ['salesAiReplies7d', 'whatsappInbound7d', 'waitingChats', 'aiFailedMessages7d', 'aiErrors7d', 'staffAttention', 'correctionsPending']
      : Object.keys(LABELS);

  return <main className="adminPage agentCenter">
    <div className="agentHero">
      <div>
        <a className="agentBack" href="/admin">Control Center <ChevronRight size={14}/></a>
        <h1>{ROLES[view].name}</h1>
        <p>{ROLES[view].description}</p>
      </div>
      <button className="agentButton secondary" disabled={!!busy} onClick={() => void load()}><RefreshCw size={16}/> Refresh</button>
    </div>

    <nav className="agentTabs" aria-label="AI agent workspaces">
      {(['supervisor', 'work', 'sales'] as Role[]).map(role => <a key={role} className={view === role ? 'selected' : ''} href={'/admin/ai-agents/' + role}>{ROLES[role].name}</a>)}
      <a href="/admin/ai-agents/human">Human Agent</a>
      <a href="/admin/ai-agents/oversight">Reply oversight</a>
    </nav>

    {error && <div role="alert" className="agentAlert error">{error}</div>}
    {notice && <div role="status" className="agentAlert success">{notice}</div>}
    {busy && <div role="status" className="agentAlert">Working... {busy.replaceAll('_', ' ')}</div>}

    {!data ? <section className="agentPanel"><p>{error ? 'Database data is unavailable. Try Refresh after checking setup.' : 'Loading live business data...'}</p></section> : <>
      <section className="agentRoleGrid">
        {[view].map(role => {
          const config = ROLES[role];
          const Icon = config.icon;
          return <article className="agentPanel roleCard" key={role}>
            <div className="agentRoleHead">
              <div className="agentIcon"><Icon size={24}/></div>
              <div><h2>{config.name}</h2><small>{config.rank}</small></div>
              <span className={'agentState ' + (isActive(role) ? 'on' : 'off')}>{isActive(role) ? 'Enabled' : 'Disabled'}</span>
            </div>
            <p>{config.description}</p>
            <div className="agentActions">
              <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('toggle', { agent: role, enabled: !isActive(role) }, isActive(role) ? 'Disable this agent? In-flight operations may already be in progress.' : undefined)}>
                <Power size={15}/>{isActive(role) ? 'Turn off' : 'Turn on'}
              </button>
              {role === 'sales' && <a className="agentButton secondary" href="/admin/ai-training">Training &amp; Commands</a>}
              {role === 'supervisor' && <a className="agentButton secondary" href="/admin/ai-agents/work">Open Work Agent</a>}
            </div>
          </article>;
        })}
      </section>

      {view === 'supervisor' && <section className="agentPanel">
        <div className="agentSectionHead"><div><h2><ShieldCheck size={19}/> Supervisor authority &amp; governance</h2><p>Supervisor is the highest AI authority. Its commands activate immediately and are ordered above Work and Sales guidance. Human safety and verified facts always remain supreme.</p></div></div>
        <div className="agentMetricGrid">
          <div className="agentMetric"><span>Work Agent</span><b>{isActive('work') ? 'Governed and enabled' : 'Disabled'}</b><button className="agentButton secondary" disabled={!!busy || !isActive('supervisor')} onClick={() => void act('toggle', { agent: 'work', enabled: !isActive('work') })}><Power size={15}/>{isActive('work') ? 'Disable Work Agent' : 'Enable Work Agent'}</button></div>
          <div className="agentMetric"><span>Supervisor commands</span><b>Immediate activation</b><small>New Supervisor directives are written as active and appear first in subordinate AI context.</small></div>
          <div className="agentMetric"><span>Work authority</span><b>Safe Sales commands</b><small>Work can approve and activate internal Sales-only instructions; conflicts and higher-risk actions go to Supervisor or Human.</small></div>
        </div>
      </section>}

      <section className="agentPanel">
        <div className="agentSectionHead"><div><h2><Activity size={19}/> Live data verification</h2><p>Source: Sky Cars MySQL - {stamp(data.facts?.collectedAt)}. Unavailable is not zero.</p></div><a href="/admin/analytics">Business analytics</a></div>
        <div className="agentMetricGrid">{cards.map(key => <div className="agentMetric" key={key}><span>{LABELS[key]}</span><strong>{pretty(metric[key])}</strong></div>)}</div>
      </section>

      <section className="agentPanel">
        <div className="agentSectionHead"><div><h2><CheckCircle2 size={19}/> {ROLES[view].name} performance</h2><p>Actual recorded events from MySQL. No placeholder or fabricated counters.</p></div>
          {data.automaticSupervision && <span className="agentState on">Automatic supervision: {(data.automaticSupervision.pending?.pending || 0)} queued</span>}
        </div>
        <div className="agentMetricGrid">
          {Object.entries(performance).map(([key, value]) => <div className="agentMetric" key={key}><span>{PERFORMANCE_LABELS[key] || key.replaceAll('_', ' ')}</span><strong>{pretty(value)}</strong></div>)}
        </div>
        {data.automaticSupervision?.state && <p className="agentMuted">Automatic Work checks use at most {data.automaticSupervision.workDailyCap}/day; Supervisor checks at most {data.automaticSupervision.supervisorDailyCap}/day. Last Work AI check: {stamp(data.automaticSupervision.state.last_work_ai_at)}. Last Supervisor AI check: {stamp(data.automaticSupervision.state.last_supervisor_ai_at)}.</p>}
      </section>

      {(view === 'work' || view === 'supervisor') && <section className="agentPanel">
        <div className="agentSectionHead"><div><h2><Globe2 size={19}/> Customer countries &amp; full list</h2><p>Counts come from recorded customer countries in MySQL. Open a country to see its customer list and full history.</p></div><a href="/admin/ai-agents/work?filter=directory">Open all customers</a></div>
        <div className="agentTableWrap"><table className="agentTable">
          <thead><tr><th>Country</th><th>All customers</th><th>WhatsApp customers</th><th>Customer list</th></tr></thead>
          <tbody>{countries.map((item: any) => <tr key={item.country}>
            <td><b>{item.country}</b></td><td>{Number(item.n).toLocaleString()}</td><td>{Number(item.whatsapp || 0).toLocaleString()}</td>
            <td><a className="agentButton secondary" href={'/admin/ai-agents/work?filter=directory&country=' + encodeURIComponent(item.country)}>View customers</a></td>
          </tr>)}
          {!countries.length && <tr><td colSpan={4}>No customer countries are recorded yet.</td></tr>}</tbody>
        </table></div>
      </section>}

      {view === 'work' && <section className="agentPanel">
        <h2>Inventory verification details</h2>
        <p>Up to 20 available listings with a missing price or approved photo. Photo approval is not physical stock verification.</p>
        <div className="agentTableWrap"><table className="agentTable">
          <thead><tr><th>Stock</th><th>Vehicle</th><th>Price</th><th>Approved photo</th></tr></thead>
          <tbody>{(data.facts.stockIssues || []).map((row: any) => <tr key={row.id}>
            <td><a href={'/vehicles/' + row.id}>{row.stock_no}</a></td>
            <td>{[row.model_year, row.brand, row.model].filter(Boolean).join(' ')}</td>
            <td>{Number(row.missing_price) ? 'Missing' : 'Present'}</td>
            <td>{Number(row.missing_approved_photo) ? 'Missing' : 'Present'}</td>
          </tr>)}
          {!data.facts.stockIssues?.length && <tr><td colSpan={4}>{data.facts.stockIssues === null ? 'Inventory data unavailable.' : 'No missing-price or missing-approved-photo records found.'}</td></tr>}</tbody>
        </table></div>
      </section>}

      <section className="agentPanel">
        <div className="agentSectionHead"><div><h2><BrainCircuit size={19}/> Run analysis</h2><p>{view === 'supervisor' ? 'Reviews the latest successful reports from both subordinate agents plus live metrics. Directives activate immediately.' : view === 'work' ? 'Examines live MySQL business data and creates evidence-based recommendations for approval.' : 'Ask Sales AI for internal recommendations without contacting customers.'}</p></div></div>
        <label htmlFor="agentQuestion">Instructions for this run (optional)</label>
        <textarea id="agentQuestion" value={question} maxLength={1000} onChange={e => setQuestion(e.target.value)} placeholder={view === 'supervisor' ? 'Review Work Agent and Sales AI performance and issue priority corrections.' : 'Review current performance and suggest the most important improvements.'}/>
        <button className="agentButton" disabled={!!busy || !isActive(view)} onClick={() => void act('analyze', { agent: view, question })}><BrainCircuit size={16}/> Run analysis now</button>
      </section>

      <AgentWorkflowPanel view={view} enabled={isActive(view)} onChanged={() => void load()}/>
      {view === 'work' && <DailyHighlights onChanged={() => void load()}/>}
      {view === 'work' && <WorkCustomers enabled={isActive('work')} countries={countries} onChanged={() => void load()}/>}

      <section className="agentPanel">
        <div className="agentSectionHead"><div><h2><ShieldCheck size={19}/> Supervised agent controls</h2><p>Supervisor governs Work Agent. Work may activate safe Sales-only improvements; Supervisor directives are immediate. Customer sends still require recorded consent and a static approved template.</p></div></div>
        <div className="agentMetricGrid">
          <div className="agentMetric"><span>Automatic coaching</span><b>{data.policy?.auto_coaching ? 'Enabled' : 'Disabled'}</b>{view !== 'sales' && <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('work_policy', { key: 'auto_coaching', value: !data.policy.auto_coaching })}>{data.policy?.auto_coaching ? 'Turn off' : 'Turn on'}</button>}</div>
          <div className="agentMetric"><span>Scheduled sending</span><b>{data.policy?.auto_dispatch ? 'Enabled' : 'Disabled'}</b>{view !== 'sales' && <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('work_policy', { key: 'auto_dispatch', value: !data.policy.auto_dispatch }, 'Allow the Work Agent to send individually approved and scheduled templates only after the seven-day check?')}>{data.policy?.auto_dispatch ? 'Turn off' : 'Turn on'}</button>}</div>
          <div className="agentMetric"><span>Supervisor auto-approval</span><b>{data.policy?.auto_approve_high ? 'High-priority only' : 'Disabled'}</b>{view !== 'sales' && <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('work_policy', { key: 'auto_approve_high', value: !data.policy.auto_approve_high })}>{data.policy?.auto_approve_high ? 'Turn off' : 'Enable for verified high priority'}</button>}<small>Only verified high-likelihood customers with consent, template, Work approval and no Supervisor hold can become approved automatically.</small></div>
          <div className="agentMetric"><span>Supervisor safety hold</span><b>{data.policy?.supervisor_hold ? 'Held' : 'Clear'}</b><small>{data.policy?.hold_reason}</small>{view !== 'sales' && <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('work_policy', { key: 'supervisor_hold', value: !data.policy.supervisor_hold })}>{data.policy?.supervisor_hold ? 'Clear after reconciliation' : 'Hold autonomous actions'}</button>}</div>
        </div>
        {view !== 'sales' && <div className="agentCommand" style={{ marginTop: 12 }}>
          <label>Work cooldown (minutes)<input type="number" min={0} max={1440} value={limitDraft.work_cooldown_minutes} onChange={e => setLimitDraft({ ...limitDraft, work_cooldown_minutes: e.target.value })} /></label>
          <label>Work analyses per day<input type="number" min={0} max={100} value={limitDraft.work_daily_cap} onChange={e => setLimitDraft({ ...limitDraft, work_daily_cap: e.target.value })} /></label>
          <label>Supervisor cooldown (minutes)<input type="number" min={0} max={1440} value={limitDraft.supervisor_cooldown_minutes} onChange={e => setLimitDraft({ ...limitDraft, supervisor_cooldown_minutes: e.target.value })} /></label>
          <label>Supervisor analyses per day<input type="number" min={0} max={100} value={limitDraft.supervisor_daily_cap} onChange={e => setLimitDraft({ ...limitDraft, supervisor_daily_cap: e.target.value })} /></label>
          <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('automation_limits', limitDraft)}>Save AI cost limits</button>
        </div>}
        {view !== 'sales' && <div className="agentActions" style={{ marginTop: 12 }}>
          <button className="agentButton secondary" disabled={!!busy || !isActive('work') || !isActive('supervisor') || !data.policy?.auto_coaching || data.policy?.supervisor_hold} onClick={() => void act('sync_coaching')}>Verify &amp; update Sales AI now</button>
          <button className="agentButton secondary" disabled={!!busy || !isActive('supervisor')} onClick={() => void act('supervisor_check')}>Run Supervisor safety check</button>
        </div>}
        <div className="agentTableWrap"><table className="agentTable">
          <thead><tr><th>Automatic Sales AI coaching</th><th>Evidence</th><th>Status</th><th>Control</th></tr></thead>
          <tbody>{(data.coaching || []).map((row: any) => <tr key={row.rule_code}>
            <td>{row.body}</td><td>{row.metric_key}: {row.evidence_value ?? 'Unavailable'}</td><td>{row.state}</td>
            <td>{row.state === 'active' && view !== 'sales' && <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('revoke_coaching', { code: row.rule_code }, 'Revoke this automatic rule? It will not reactivate automatically.')}>Revoke</button>}</td>
          </tr>)}{!data.coaching?.length && <tr><td colSpan={4}>No verified automatic coaching yet.</td></tr>}</tbody>
        </table></div>
        <h3 style={{ marginTop: 20 }}>Verified knowledge synchronized to Sales AI</h3>
        <p>Only approved business knowledge is referenced. Update fetches the current approved version; revoke removes Work Agent promotion without deleting the original knowledge.</p>
        <div className="agentTableWrap"><table className="agentTable">
          <thead><tr><th>Approved source instruction</th><th>Version</th><th>Link state</th><th>Action</th></tr></thead>
          <tbody>{(data.knowledgeLinks || []).map((row: any) => {
            const current = row.source_status === 'approved' && Number(row.source_active) === 1;
            const stale = !current || Number(row.current_version) !== Number(row.version);
            return <tr key={row.knowledge_id}>
              <td><b>{row.title || 'Source unavailable'}</b><small>{row.scope}{row.content ? ' - ' + String(row.content).slice(0, 180) : ''}</small></td>
              <td>linked v{row.version}{row.current_version ? ` - approved v${row.current_version}` : ''}</td>
              <td><span className={'agentState ' + (current && row.state === 'active' && !stale ? 'on' : '')}>{!current ? 'Source withdrawn/inactive' : stale ? 'Update available' : row.state}</span></td>
              <td><div className="agentActions">
                {view !== 'sales' && <button className="agentButton secondary" disabled={!!busy || !current} onClick={() => void act('update_knowledge_link', { id: row.knowledge_id })}><RefreshCw size={14}/> Update from approved source</button>}
                {row.state === 'active' && view !== 'sales' && <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('revoke_knowledge_link', { id: row.knowledge_id }, 'Stop Work Agent promoting this approved source? The original approved knowledge remains available through Sales AI training.')}>Revoke promotion</button>}
              </div></td>
            </tr>;
          })}{!data.knowledgeLinks?.length && <tr><td colSpan={4}>No verified knowledge links yet.</td></tr>}</tbody>
        </table></div>
      </section>

      {view === 'work' && <section className="agentPanel">
        <div className="agentSectionHead"><div><h2><MessageSquare size={19}/> WhatsApp follow-up &amp; review desk</h2><p>Work scores the full customer history, creates priority drafts and checks consent/template rules. Only verified high-likelihood candidates can receive Supervisor automatic approval; sending still requires seven full days, explicit consent, an approved template and no hold.</p></div><button className="agentButton" disabled={!isActive('work') || !!busy} onClick={() => void act('prepare_candidates')}><ClipboardList size={15}/> Prepare candidate list &amp; drafts</button></div>
        <div className="agentTemplateGrid">{['followup', 'review'].map(kind => <div className="agentTemplate" key={kind}>
          <b>{kind === 'review' ? 'Review request' : 'Follow-up'}</b>
          {data.templates[kind] ? <><span className="agentState on">Configured - approval must match Meta</span><p>{data.templates[kind].name} - {data.templates[kind].language}</p><p>{data.templates[kind].body}</p></> : <p className="agentMuted">Approved static Meta template required in environment settings.</p>}
        </div>)}</div>
        <div className="agentTableWrap"><table className="agentTable">
          <thead><tr><th>Conversation</th><th>Suggested action</th><th>Language</th><th>Status / evidence</th><th>Controls</th></tr></thead>
          <tbody>{data.followups.map((item: any) => <tr key={item.id}>
            <td><b>{item.full_name || `Conversation #${item.conversation_id}`}</b><small>{item.country || 'Country unknown'} · ...{item.last_four}{item.priority_score != null ? ` · priority ${item.priority_score}/100` : ''}<br/>Last chat activity: {stamp(item.last_message_at)}<br/>Earliest: {stamp(item.earliest_followup)}</small></td>
            <td>{item.kind === 'review' ? 'Request honest feedback' : 'Check if customer still needs help'}<small>{item.priority_label || ''}{item.template_body || data.templates[item.kind]?.body || 'Template not configured'}</small></td>
            <td>{item.preferred_language || 'Not recorded'}</td>
            <td><span className="agentState">{item.status}</span><small>{item.detail || stamp(item.created_at)}</small></td>
            <td><div className="agentActions">
              {item.status === 'draft' && <button className="agentButton secondary" disabled={!!busy || !isActive('work') || !data.templates[item.kind]} onClick={() => void act('approve_followup', { id: item.id }, 'Approve this exact template for this customer? Confirm their language and consent.')}>Approve</button>}
              {item.status === 'draft' && <button className="agentButton secondary" disabled={!!busy || !isActive('work') || !isActive('supervisor') || !data.templates[item.kind] || !data.policy?.auto_dispatch || data.policy?.supervisor_hold} onClick={() => void act('schedule_followup', { id: item.id }, 'Approve this exact template and schedule automatic sending after day seven? Confirm customer consent and language.')}>Approve &amp; schedule</button>}
              {item.status === 'approved' && <button className="agentButton" disabled={!!busy || !isActive('work') || !!data.policy?.supervisor_hold || !item.earliest_followup || new Date(item.earliest_followup).getTime() > Date.now()} onClick={() => void act('send_followup', { id: item.id }, 'Send the approved WhatsApp template to this customer now?')}><Send size={14}/> Send</button>}
              {['uncertain', 'sending'].includes(item.status) && <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('reconcile_delivery', { id: item.id }, 'Confirm you checked the actual Meta delivery outcome. This will not retry the message.')}>Reconcile</button>}
              {['draft', 'approved', 'scheduled', 'blocked'].includes(item.status) && <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('cancel_followup', { id: item.id })}>Cancel</button>}
            </div></td>
          </tr>)}{!data.followups.length && <tr><td colSpan={5}>No follow-up records. Enable Work Agent and scan for eligible customers.</td></tr>}</tbody>
        </table></div>
      </section>}

      <section className="agentPanel">
        <div className="agentSectionHead"><div><h2><ClipboardList size={19}/> Recommendations &amp; commands</h2><p>{pending.length} awaiting review. Supervisor directives, safe Work-to-Sales directives and human administrator commands activate immediately; other recommendations require approval.</p></div></div>
        <div className="agentCommand">
          <label>Send a guidance command to<select value={target} onChange={e => setTarget(e.target.value as Role)}>{Object.entries(ROLES).map(([key, value]) => <option key={key} value={key}>{value.name}</option>)}</select></label>
          <label>{view === 'supervisor' ? 'Supervisor direct command (activated immediately)' : 'Administrator instruction (activated immediately)'}<textarea value={command} maxLength={1000} onChange={e => setCommand(e.target.value)} placeholder="Describe the exact behavior, reason, scope and priority. Supervisor commands appear above Work and Sales guidance."/></label>
          <button className="agentButton" disabled={!!busy || !command.trim() || (scopeType === 'customer' && !scopeCustomerId) || (scopeType === 'conversation' && !scopeConversationId)} onClick={() => void act('command', {
            target, body: command, source: view === 'supervisor' ? 'supervisor' : 'owner',
            scope_type: scopeType, customer_id: scopeCustomerId || null, conversation_id: scopeConversationId || null,
            reason: view === 'supervisor' ? 'Supervisor governance decision' : 'Human administrator instruction',
            priority: scopeType === 'global' ? 70 : 90,
            expires_at: scopeType === 'global' ? null : new Date(Date.now() + 24 * 3600000).toISOString(),
            completion_condition: scopeType === 'global' ? null : 'Completed after the scoped correction is applied and verified.',
            execution_mode: view === 'supervisor' && target === 'work' ? 'task' : 'guidance',
          })}><Send size={15}/>{view === 'supervisor' ? (target === 'work' ? 'Issue Work task' : 'Issue Supervisor command') : 'Activate instruction'}</button>
        </div>
        <div className="agentCommand">
          <label>Command scope<select value={scopeType} onChange={e => setScopeType(e.target.value as 'global' | 'customer' | 'conversation')}><option value="global">Global instruction</option><option value="customer">This customer only</option><option value="conversation">This conversation only</option></select></label>
          {scopeType === 'customer' && <label>Customer ID<input type="number" min={1} value={scopeCustomerId} onChange={e => setScopeCustomerId(e.target.value)} placeholder="Customer ID"/></label>}
          {scopeType === 'conversation' && <label>Conversation ID<input type="number" min={1} value={scopeConversationId} onChange={e => setScopeConversationId(e.target.value)} placeholder="Conversation ID"/></label>}
        </div>
        <div className="agentTableWrap"><table className="agentTable">
          <thead><tr><th>From -&gt; To / Type</th><th>Instruction / Description</th><th>Evidence</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{guidance.map((item: any) => <tr key={item.id}>
            <td><b>{roleName(item.source)} -&gt; {roleName(item.target)}</b><small>{COMMAND_KINDS[item.kind] || item.kind || 'Instruction'}<br/>{stamp(item.created_at)}</small></td>
            <td>{editingId === item.id
              ? <><textarea value={editBody} maxLength={1000} onChange={e => setEditBody(e.target.value)}/><div className="agentActions"><button className="agentButton" disabled={!!busy || !editBody.trim()} onClick={() => void act('update_guidance', { id: item.id, body: editBody })}>Save update</button><button className="agentButton secondary" disabled={!!busy} onClick={() => { setEditingId(null); setEditBody(''); }}>Cancel</button></div></>
              : <>{item.summary || item.body}<small>{item.body && item.summary && item.summary !== item.body ? item.body : ''}</small></>}
            </td>
            <td><small>{item.evidence || 'No evidence text recorded'}</small></td>
            <td><span className={'agentState ' + (item.status === 'active' ? 'on' : '')}>{item.status}</span></td>
            <td><div className="agentActions">
              {item.status === 'pending' && <><button className="agentButton" disabled={!!busy} onClick={() => void act('review', { id: item.id, status: 'active' }, 'Activate this recommendation?')}><CheckCircle2 size={14}/> Approve</button><button className="agentButton secondary" disabled={!!busy} onClick={() => void act('review', { id: item.id, status: 'rejected' })}>Reject</button></>}
              {editingId !== item.id && <button className="agentButton secondary" disabled={!!busy} onClick={() => { setEditingId(item.id); setEditBody(item.body || ''); }}><Pencil size={14}/> Update</button>}
              {item.status === 'active' && item.source !== 'owner' && <button className="agentButton secondary" disabled={!!busy} onClick={() => void reportCommand(item)}><Flag size={14}/> Report to {item.source === 'supervisor' ? 'Human Admin' : 'Supervisor'}</button>}
              {['pending','active'].includes(item.status) && <button className="agentButton secondary" disabled={!!busy} onClick={() => void supersedeCommand(item)}>Supersede</button>}
              {item.applied_at && <button className="agentButton secondary" disabled={!!busy} onClick={() => void verifyCommand(item)}><CheckCircle2 size={14}/> Verify result</button>}
              {item.status === 'active' && <button className="agentButton secondary" disabled={!!busy} onClick={() => void act('review', { id: item.id, status: 'revoked' })}>Revoke</button>}
            </div></td>
          </tr>)}{!guidance.length && <tr><td colSpan={5}>No guidance recorded for this workspace yet.</td></tr>}</tbody>
        </table></div>
      </section>

      <section className="agentPanel">
        <div className="agentSectionHead"><div><h2><ClipboardList size={19}/> Command accountability &amp; verification</h2><p>Every command records its authority, scope, reason, delivery to the receiving agent, execution result and verification history.</p></div></div>
        <div className="agentTableWrap"><table className="agentTable">
          <thead><tr><th>Command / Authority</th><th>Receiver / Scope</th><th>Lifecycle stage</th><th>Execution</th><th>Verification</th><th>History</th></tr></thead>
          <tbody>{guidance.map((item: any) => {
            const history = (data.commandHistory || []).filter((entry: any) => Number(entry.command_id) === Number(item.id)).reverse();
            return <tr key={`account-${item.id}`}>
              <td><b>CMD-{String(item.id).padStart(5, '0')}</b><small>{readableAuthority(item.authority_level || item.source)}<br/>Created {stamp(item.created_at)}{item.expires_at ? `<br/>Expires ${stamp(item.expires_at)}` : ''}</small></td>
              <td>{roleName(item.target)}<small>{item.scope_type || 'global'}{item.customer_id ? ` · customer #${item.customer_id}` : ''}{item.conversation_id ? ` · conversation #${item.conversation_id}` : ''}<br/>Mode: {item.execution_mode || 'guidance'}</small></td>
              <td><span className={'agentState ' + (['active','completed'].includes(item.status) ? 'on' : '')}>{item.status}</span><small>{item.reason || item.summary || 'No separate reason recorded.'}</small></td>
              <td>{item.execution_result || (item.applied_at ? `Applied ${stamp(item.applied_at)} (${item.applied_count || 1} time(s)).` : 'Not applied yet.')}<small>{item.completion_condition || ''}</small></td>
              <td>{item.verification_result || 'Awaiting execution evidence.'}{item.verified_at ? <small>{stamp(item.verified_at)} · {item.verified_by || 'system'}</small> : null}</td>
              <td><details><summary>{history.length} recorded stage(s)</summary><small>{history.length ? history.map((entry: any) => `${stamp(entry.created_at)} · ${entry.action}${entry.status ? ` → ${entry.status}` : ''} · ${entry.notes || ''}`).join('\n\n') : 'Legacy command created before detailed history was enabled.'}</small></details></td>
            </tr>;
          })}{!guidance.length && <tr><td colSpan={6}>No commands recorded for this workspace.</td></tr>}</tbody>
        </table></div>
      </section>

      <section className="agentPanel">
        <h2>Analysis reports &amp; priority summary ({runs.length})</h2>
        <p className="agentMuted">Reports are collapsed by default — expand only the priority/report you need. The summary line shows agent, status and time; full reasoning stays hidden until you click. Newest reports appear first.</p>
        {runs.length
          ? runs.map((run: any) => <details className="agentReport" key={run.id}>
              <summary><b>{roleName(run.agent)}</b> - {run.status} - {stamp(run.created_at)} - Report #{run.id}</summary>
              <p>{run.report || 'Analysis running or no report recorded.'}</p>
            </details>)
          : <p className="agentMuted">No analysis reports for this agent yet. Use Run analysis above.</p>}
      </section>
    </>}
  </main>;
}
