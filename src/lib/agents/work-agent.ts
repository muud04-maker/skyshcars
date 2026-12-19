import { callAgentJson } from './model';
import {
  createWorkflowJob, updateWorkflowJob, workflowEvidence, workflowEvent, workflowJob, workDirectiveAllowed,
} from '../agent-workflow';

export const WORK_SYSTEM = `You are Work Agent AI, Sky Cars' independent operations manager and direct manager of Sales AI under Supervisor AI.
You receive Sales AI's presentation and independently challenge it using inventory, customer history, consent, templates, staffing and operational evidence. Do not assume Sales is correct.
You may:
1. approve or modify one INTERNAL Sales AI instruction when it is safe, specific and supported by evidence; it will activate immediately for Sales AI;
2. reject a weak proposal and provide your own internal Sales instruction if useful;
3. escalate to Supervisor AI when evidence conflicts, the action is high-risk, outside Work authority, or cannot be verified.
You cannot send or contact customers, approve prices/payments/refunds, change stock, consent, authentication, secrets, code or Supervisor settings.
Return JSON only:
{"decision":"approve|modify|reject|escalate","report":"your independent review","directive":"one concise internal Sales AI instruction, or empty","evidence":"specific supporting evidence","confidence":0-1}`;

export async function runWorkAgent(input: { jobId?: number; question?: string; actor: string }) {
  const { enabled } = await import('../agent-control');
  if (!await enabled('work')) throw new Error('Enable Work Agent AI first');
  let job = input.jobId ? await workflowJob(Number(input.jobId)) : null;
  if (!job) {
    const id = await createWorkflowJob({
      title: input.question ? `Independent Work task: ${String(input.question).slice(0, 80)}` : 'Independent Work operations review',
      question: String(input.question || 'Review sales and operations independently and issue a safe Sales improvement or escalate.').slice(0, 2000),
      source_agent: 'work', status: 'work_review', priority: 60, created_by: input.actor,
    });
    job = await workflowJob(id);
  }
  if (!job) throw new Error('Work task not found');
  if (!['work_review','sales_submitted','human_required'].includes(job.status)) throw new Error('This task is not waiting for Work review');

  const context = await workflowEvidence(job, 'work');
  let decision = await callAgentJson<any>({ system: WORK_SYSTEM, context, temperature: 0.1, maxTokens: 700 }).catch(() => null);
  if (!decision) {
    const directive = String(job.sales_directive || '').trim();
    const blocked = workDirectiveAllowed(directive);
    decision = directive && !blocked
      ? { decision: 'approve', report: 'Work fallback: Sales directive passed independent safety and scope checks.', directive, evidence: 'provider_unavailable; deterministic Work rules used', confidence: 0.6 }
      : { decision: 'escalate', report: 'Work fallback: the proposal could not be independently verified or completed.', directive: '', evidence: 'provider_unavailable and no safe Sales directive', confidence: 0.4 };
  }
  const requested = ['approve','modify','reject','escalate'].includes(String(decision.decision))
    ? String(decision.decision) : 'escalate';
  const directive = String(decision.directive || job.sales_directive || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  const report = String(decision.report || 'No Work report returned.').slice(0, 8000);
  const evidence = String(decision.evidence || '').slice(0, 1000);

  if (requested === 'reject') {
    await updateWorkflowJob(job.id, { status: 'rejected', work_decision: 'rejected', work_report: report, work_directive: directive || null });
    await workflowEvent(job.id, 'work', 'reject', 'rejected', report, input.actor);
    return { jobId: job.id, decision: 'rejected', executed: false, status: 'rejected', report };
  }

  if (requested === 'approve' || requested === 'modify') {
    const blocked = workDirectiveAllowed(directive);
    if (!blocked) {
      let guidanceId: number | null = null;
      try {
        const { createGuidance } = await import('../agent-control');
        guidanceId = await createGuidance('work', 'sales', directive, evidence || report, input.actor, true);
      } catch (e: any) {
        const escalation = `Work approval could not be executed: ${String(e?.message || e).slice(0, 300)}`;
        await updateWorkflowJob(job.id, {
          status: 'supervisor_review', work_decision: 'escalated', work_report: `${report}\n${escalation}`,
          work_directive: directive || null,
        });
        await workflowEvent(job.id, 'work', 'escalate', 'supervisor_review', escalation, input.actor);
        return { jobId: job.id, decision: 'escalated', executed: false, status: 'supervisor_review', report: escalation };
      }
      await updateWorkflowJob(job.id, {
        status: 'completed', work_decision: requested === 'modify' ? 'modified' : 'approved',
        work_report: report, work_directive: directive,
      });
      await workflowEvent(job.id, 'work', 'execute_sales_command', 'completed',
        `${guidanceId ? `Sales guidance #${guidanceId}: ` : ''}${directive}`, input.actor);
      return { jobId: job.id, decision: requested, executed: true, status: 'completed', guidanceId, report, directive };
    }
    const escalation = `Work approved conditionally but did not execute: ${blocked}`;
    await updateWorkflowJob(job.id, {
      status: 'supervisor_review', work_decision: 'escalated', work_report: `${report}\n${escalation}`, work_directive: directive || null,
    });
    await workflowEvent(job.id, 'work', 'escalate', 'supervisor_review', escalation, input.actor);
    return { jobId: job.id, decision: 'escalated', executed: false, status: 'supervisor_review', report: escalation };
  }

  await updateWorkflowJob(job.id, {
    status: 'supervisor_review', work_decision: 'escalated', work_report: report, work_directive: directive || null,
  });
  await workflowEvent(job.id, 'work', 'escalate', 'supervisor_review', report, input.actor);
  return { jobId: job.id, decision: 'escalated', executed: false, status: 'supervisor_review', report };
}
