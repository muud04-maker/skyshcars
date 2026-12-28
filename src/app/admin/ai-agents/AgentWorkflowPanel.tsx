'use client';

import { useEffect, useState } from 'react';
import { Bot, BrainCircuit, CheckCircle2, ChevronRight, Flag, RefreshCw, ShieldCheck } from 'lucide-react';

type View = 'sales' | 'work' | 'supervisor';
const endpoint = (view: View) => `/api/admin/ai-agents/${view}`;
const stamp = (value: string) => value ? new Date(String(value).replace(' ', 'T')).toLocaleString() : '';
const readable = (value: unknown) => String(value || '').replaceAll('_', ' ');

export default function AgentWorkflowPanel({ view, enabled, onChanged }: { view: View; enabled: boolean; onChanged: () => void }) {
  const [jobs, setJobs] = useState<any[]>([]);
  const [recent, setRecent] = useState<any[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    const response = await fetch(endpoint(view), { cache: 'no-store' });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || 'Unable to load agent workflow');
    setJobs(Array.isArray(json.jobs) ? json.jobs : []);
    setRecent(Array.isArray(json.recent) ? json.recent : []);
  }
  useEffect(() => { void load().catch((e: any) => setError(e.message)); }, [view]);

  async function run(jobId?: number) {
    if (busy) return;
    setBusy(jobId ? `job-${jobId}` : 'independent'); setError(''); setNotice('');
    try {
      const response = await fetch(endpoint(view), {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ job_id: jobId, question }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Agent command failed');
      if (jobId) {
        setNotice(json.executed ? `${view === 'work' ? 'Work' : 'Supervisor'} executed the approved internal directive immediately.` : `Task moved to ${readable(json.status || json.decision)}.`);
      } else {
        setNotice(`${view === 'sales' ? 'Sales presentation' : view === 'work' ? 'Work review' : 'Supervisor review'} #${json.jobId} completed: ${readable(json.status || json.decision)}.`);
        setQuestion('');
      }
      await load(); onChanged();
    } catch (e: any) { setError(e.message || 'Agent command failed'); }
    finally { setBusy(''); }
  }

  async function runFullWorkflow() {
    if (busy) return;
    setBusy('full'); setError(''); setNotice('');
    try {
      const response = await fetch('/api/admin/ai-agents/workflow', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: question || 'Review current sales performance and present the most important improvement.' }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Full agent workflow failed');
      setNotice(`Workflow #${json.jobId} finished as ${readable(json.status)}${json.executed ? '; a safe internal command was activated' : ''}${json.humanRequired ? '; Human Agent approval is required' : ''}.`);
      setQuestion('');
      await load(); onChanged();
    } catch (e: any) { setError(e.message || 'Full agent workflow failed'); }
    finally { setBusy(''); }
  }

  const title = view === 'sales' ? 'Independent Sales command' : view === 'work' ? 'Independent Work command' : 'Independent Supervisor command';
  const description = view === 'sales'
    ? 'Sales starts the job by presenting one evidence-based sales or customer opportunity. It does not execute or contact the customer.'
    : view === 'work'
      ? 'Work reviews Sales independently. Safe Sales guidance can be approved and activated immediately; conflicts or authority gaps go to Supervisor.'
      : 'Supervisor audits conflicts independently. Safe directives activate immediately; financial, legal, consent or uncertain cases go to Human Agent.';

  return <section className="agentPanel">
    <div className="agentSectionHead"><div><h2>{view === 'sales' ? <BrainCircuit size={19}/> : view === 'work' ? <Bot size={19}/> : <ShieldCheck size={19}/>} {title}</h2><p>{description}</p></div>
      <button className="agentButton secondary" disabled={!!busy} onClick={() => void load().catch((e: any) => setError(e.message))}><RefreshCw size={15}/> Refresh</button></div>
    {error && <p className="agentAlert error" role="alert">{error}</p>}
    {notice && <p className="agentAlert success" role="status">{notice}</p>}
    <div className="agentCommand">
      <label>{view === 'sales' ? 'Sales presentation request' : view === 'work' ? 'Work task (optional)' : 'Supervisor audit request'}<textarea value={question} onChange={e => setQuestion(e.target.value)} maxLength={1000} placeholder={view === 'sales' ? 'Review current sales performance and present the most important improvement.' : view === 'work' ? 'Independently review operations and decide whether Sales needs a new instruction or Supervisor review.' : 'Independently audit a conflict and decide whether a directive is safe or Human approval is required.'}/></label>
      <button className="agentButton" disabled={!!busy || !enabled || !question.trim()} onClick={() => void run()}><BrainCircuit size={15}/>{busy === 'independent' ? 'Working...' : view === 'sales' ? 'Start Sales job' : view === 'work' ? 'Run Work independently' : 'Run Supervisor independently'}</button>
    </div>
    {view === 'sales' && <div className="agentActions" style={{ marginBottom: 14 }}><button className="agentButton secondary" disabled={!!busy || !enabled} onClick={() => void runFullWorkflow()}><ShieldCheck size={15}/>{busy === 'full' ? 'Running Sales → Work → Supervisor...' : 'Run full Sales → Work → Supervisor workflow'}</button></div>}

    {view !== 'sales' && <div className="agentTableWrap"><table className="agentTable">
      <thead><tr><th>Waiting task</th><th>Source proposal / evidence</th><th>Priority</th><th>Action</th></tr></thead>
      <tbody>{jobs.map((job: any) => <tr key={job.id}>
        <td><b><a href={'/admin/sales-suite?tab=room&job=' + job.id}>#{job.id} {job.title}</a></b><small>{readable(job.source_agent)} · {stamp(job.created_at)}</small></td>
        <td>{job.sales_report || job.work_report || job.question}<small>{job.sales_directive || job.work_directive || 'No directive yet'}</small></td>
        <td><span className="agentState on">{job.priority}/100</span></td>
        <td><button className="agentButton" disabled={!!busy || !enabled} onClick={() => void run(Number(job.id))}>{view === 'work' ? 'Review & decide' : 'Supervise & decide'}<ChevronRight size={14}/></button></td>
      </tr>)}{!jobs.length && <tr><td colSpan={4}>{view === 'work' ? 'No Sales proposals are waiting for Work review.' : 'No escalations are waiting for Supervisor review.'}</td></tr>}</tbody>
    </table></div>}

    {view === 'sales' && <div className="agentTableWrap"><table className="agentTable">
      <thead><tr><th>Recent Sales presentation</th><th>Evidence report</th><th>Proposed directive</th><th>Status</th></tr></thead>
      <tbody>{jobs.slice(0, 12).map((job: any) => <tr key={job.id}>
        <td><b><a href={'/admin/sales-suite?tab=room&job=' + job.id}>#{job.id} {job.title}</a></b><small>{stamp(job.created_at)}</small></td>
        <td>{job.sales_report}<small>{job.sales_action ? readable(job.sales_action) : ''}</small></td>
        <td>{job.sales_directive || 'No executable directive'}</td>
        <td><span className={'agentState ' + (job.status === 'completed' ? 'on' : '')}>{readable(job.status)}</span></td>
      </tr>)}{!jobs.length && <tr><td colSpan={4}>Sales has not presented a job yet.</td></tr>}</tbody>
    </table></div>}

    {view !== 'sales' && recent.length > 0 && <details style={{ marginTop: 14 }}><summary>Recent {view === 'work' ? 'Work' : 'Supervisor'} decisions</summary>
      <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Task</th><th>Decision</th><th>Report</th></tr></thead>
        <tbody>{recent.slice(0, 12).map((job: any) => <tr key={job.id}><td><a href={'/admin/sales-suite?tab=room&job=' + job.id}>#{job.id} {job.title}</a></td><td>{readable(job.work_decision || job.supervisor_decision || job.status)}</td><td>{job.work_report || job.supervisor_report || job.human_note || ''}</td></tr>)}</tbody>
      </table></div></details>}

    <div className="agentActions" style={{ marginTop: 14 }}><a className="agentButton secondary" href="/admin/ai-agents/human"><Flag size={15}/> Open Human Agent queue</a></div>
  </section>;
}
