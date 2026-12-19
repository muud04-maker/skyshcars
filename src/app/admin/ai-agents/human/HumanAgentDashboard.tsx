'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronRight, Flag, RefreshCw, Send, UserRound, XCircle } from 'lucide-react';
import '../agents.css';

const stamp = (value: string) => value ? new Date(String(value).replace(' ', 'T')).toLocaleString() : '';
const readable = (value: unknown) => String(value || '').replaceAll('_', ' ');

export default function HumanAgentDashboard() {
  const [jobs, setJobs] = useState<any[]>([]);
  const [detail, setDetail] = useState<any>(null);
  const [note, setNote] = useState('');
  const [directive, setDirective] = useState('');
  const [target, setTarget] = useState('sales');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    const response = await fetch('/api/admin/ai-agents/human?status=human_required,human_review', { cache: 'no-store' });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || 'Unable to load Human Agent queue');
    setJobs(Array.isArray(json.jobs) ? json.jobs : []);
  }
  useEffect(() => { void load().catch((e: any) => setError(e.message)); }, []);

  async function open(id: number) {
    if (busy) return;
    setBusy(`detail-${id}`); setError(''); setNotice('');
    try {
      const response = await fetch('/api/admin/ai-agents/human?view=detail&id=' + id, { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Unable to load human task');
      setDetail(json);
      setDirective(json.job.supervisor_directive || '');
      setTarget(json.job.supervisor_target || 'sales');
      setNote('');
    } catch (e: any) { setError(e.message); }
    finally { setBusy(''); }
  }

  async function act(action: 'claim' | 'resolve', decision?: 'approve' | 'reject' | 'resolved') {
    if (!detail?.job?.id || busy) return;
    if (decision === 'approve' && !window.confirm('Activate this instruction immediately for the selected agent?')) return;
    setBusy(action); setError(''); setNotice('');
    try {
      const response = await fetch('/api/admin/ai-agents/human', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, id: detail.job.id, decision, note, directive, target }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Human Agent action failed');
      setNotice(action === 'claim' ? 'Task claimed.' : `Human decision saved: ${readable(decision)}.`);
      if (action === 'resolve') { setDetail(null); setNote(''); setDirective(''); }
      await load();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(''); }
  }

  async function claim(id: number) {
    if (busy) return;
    setBusy(`claim-${id}`); setError(''); setNotice('');
    try {
      const response = await fetch('/api/admin/ai-agents/human', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'claim', id }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Could not claim task');
      setNotice(`Task #${id} claimed by you.`);
      await load();
      if (detail?.job?.id === id) setDetail((current: any) => current ? {
        ...current, job: { ...current.job, status: 'human_review', assigned_to: json.assigned_to || 'You' },
      } : current);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(''); }
  }

  const job = detail?.job, customer = detail?.customer, qualification = detail?.qualification;
  return <main className="adminPage agentCenter">
    <div className="agentHero">
      <div><a className="agentBack" href="/admin/ai-agents/supervisor">AI Agents <ChevronRight size={14}/></a><h1>Human Agent</h1><p>Humans take ownership when Supervisor AI cannot verify, hesitates, or the action is financial, legal, consent-related or otherwise outside safe AI authority.</p></div>
      <button className="agentButton secondary" disabled={!!busy} onClick={() => void load().catch((e: any) => setError(e.message))}><RefreshCw size={16}/> Refresh queue</button>
    </div>
    <nav className="agentTabs" aria-label="AI agent workspaces">
      <a href="/admin/ai-agents/supervisor">Supervisor AI</a><a href="/admin/ai-agents/work">Work Agent AI</a><a href="/admin/ai-agents/sales">Sales AI</a><a className="selected" href="/admin/ai-agents/human">Human Agent</a>
    </nav>
    {error && <p className="agentAlert error" role="alert">{error}</p>}
    {notice && <p className="agentAlert success" role="status">{notice}</p>}
    {busy && <p className="agentAlert" role="status">Working... {readable(busy)}</p>}

    <section className="agentPanel">
      <div className="agentSectionHead"><div><h2><Flag size={19}/> Human approval queue</h2><p>Tasks appear here only after Sales, Work and Supervisor have recorded the evidence and reason for human ownership.</p></div></div>
      <div className="agentTableWrap"><table className="agentTable">
        <thead><tr><th>Customer / Task</th><th>Country &amp; purchase priority</th><th>Source &amp; reason</th><th>Assigned</th><th>Action</th></tr></thead>
        <tbody>{jobs.map((item: any) => <tr key={item.id}>
          <td><b>#{item.id} {item.title}</b><small>{item.full_name || 'No customer attached'} · {item.phone || ''}</small></td>
          <td><b>{item.country || 'Unknown'}</b><small>{item.priority_score == null ? 'Not evaluated' : `${item.priority_score}/100 · ${item.priority_label || ''}`}</small></td>
          <td>{readable(item.source_agent)} -&gt; Human<small>{item.supervisor_report || item.work_report || item.sales_report || item.question}</small></td>
          <td>{item.assigned_to || 'Unclaimed'}<small>{readable(item.status)}</small></td>
          <td><div className="agentActions"><button className="agentButton secondary" disabled={!!busy} onClick={() => void open(Number(item.id))}><UserRound size={14}/> Open file</button>{item.status === 'human_required' && <button className="agentButton" disabled={!!busy} onClick={() => void claim(Number(item.id))}>Take task</button>}</div></td>
        </tr>)}{!jobs.length && <tr><td colSpan={5}>No human approvals are waiting. Sales, Work and Supervisor are handling the current queue.</td></tr>}</tbody>
      </table></div>
    </section>

    {detail && <section className="agentPanel">
      <div className="agentSectionHead"><div><h2><UserRound size={19}/> Human file #{job.id}: {job.title}</h2><p>{customer?.name || 'No customer attached'} · {customer?.country || 'Country unknown'} · {qualification?.label || 'Not evaluated'}</p></div><div className="agentActions">{job.status === 'human_required' && <button className="agentButton" disabled={!!busy} onClick={() => void claim(Number(job.id))}>Take task</button>}<button className="agentButton secondary" onClick={() => setDetail(null)}>Close</button></div></div>
      <div className="workInfoGrid">
        {Object.entries({ Customer: customer?.name, Country: customer?.country, Language: customer?.language, Phone: customer?.phone,
          'Purchase score': qualification ? `${qualification.score}/100` : 'Not evaluated', 'Buying status': qualification?.label,
          'Current vehicle': customer?.current_vehicle ? [customer.current_vehicle.model_year, customer.current_vehicle.brand, customer.current_vehicle.model, customer.current_vehicle.stock_no].filter(Boolean).join(' ') : 'None recorded',
          'Memory': customer?.memory || 'No stored summary' }).map(([k, v]) => <div key={k}><small>{k}</small><b>{v || 'Not recorded'}</b></div>)}
      </div>
      <div className="workPlanGrid">
        <div className="agentTemplate"><h3>Sales Agent presentation</h3><p>{job.sales_report || 'No Sales presentation'}</p><b>{job.sales_directive || ''}</b></div>
        <div className="agentTemplate"><h3>Work Agent review</h3><p>{job.work_report || 'No Work report'}</p><b>{readable(job.work_decision || 'not reviewed')}</b><small>{job.work_directive || ''}</small></div>
        <div className="agentTemplate"><h3>Supervisor decision</h3><p>{job.supervisor_report || 'No Supervisor report'}</p><b>{readable(job.supervisor_decision || 'not reviewed')}</b><small>{job.supervisor_directive || ''}</small></div>
      </div>
      <div className="agentTemplate"><h3>Human decision</h3>
        <label>Decision note (required)<textarea value={note} onChange={e => setNote(e.target.value)} maxLength={2000} placeholder="What did you verify, decide or change?"/></label>
        <label>Internal directive to activate (optional; required for Approve &amp; execute)<textarea value={directive} onChange={e => setDirective(e.target.value)} maxLength={1000} placeholder="Exact internal instruction for Sales AI or Work Agent"/></label>
        <label>Apply directive to<select value={target} onChange={e => setTarget(e.target.value)}><option value="sales">Sales AI</option><option value="work">Work Agent AI</option></select></label>
        <div className="agentActions"><button className="agentButton" disabled={!!busy || !note.trim()} onClick={() => void act('resolve', 'approve')}><CheckCircle2 size={15}/> Approve &amp; execute</button><button className="agentButton secondary" disabled={!!busy || !note.trim()} onClick={() => void act('resolve', 'resolved')}><Send size={15}/> Resolve with note</button><button className="agentButton secondary" disabled={!!busy || !note.trim()} onClick={() => void act('resolve', 'reject')}><XCircle size={15}/> Reject</button></div>
      </div>
      <details open><summary>Full customer conversation history ({detail.history?.length || 0} newest messages)</summary>
        <div className="workTimeline">{(detail.history || []).map((m: any) => <article key={m.id}><b>{m.sender} · {m.direction} · {m.channel}</b><small>{stamp(m.created_at)}</small><p>{m.body || '[' + m.message_type + ']'}</p></article>)}</div>
      </details>
      <details><summary>Workflow audit trail ({detail.events?.length || 0})</summary><div className="workTimeline">{(detail.events || []).map((e: any) => <article key={e.id}><b>{e.agent} · {readable(e.action)}</b><small>{stamp(e.created_at)} · {e.actor || 'system'}</small><p>{e.body}</p></article>)}</div></details>
    </section>}
  </main>;
}
