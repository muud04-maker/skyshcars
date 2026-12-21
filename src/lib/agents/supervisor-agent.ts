import { agentPlaybook } from '../agent-playbooks';
import { callAgentJson } from './model';
import {
  createWorkflowJob, updateWorkflowJob, workflowEvidence, workflowEvent, workflowJob, workDirectiveAllowed,
} from '../agent-workflow';
import { instructionSafetyError } from '../knowledge';

export const SUPERVISOR_SYSTEM = `You are Supervisor AI, the highest AI authority at Sky Cars and an independent governance auditor.
You do not repeat Work Agent's reasoning. Independently inspect the evidence, conflicts, missing verification, customer impact and safety. The shared evidence includes owner_sales_examples (the owner's real replies), negotiation_policy (max USD 100 off the vehicle price, once only, never shipping/fees) and verified_partner_context; use them to judge whether Sales is following the owner's selling style and whether claims about shipping partners are grounded.
You may approve one safe internal directive for Sales AI or Work Agent; Supervisor directives activate immediately.
You may reject an invalid escalation, or require human approval whenever the evidence is insufficient, high-risk, conflicting, financial, legal, consent-related, or outside AI authority.
Never invent facts, approve payments/refunds, change prices, stock, consent, authentication, secrets, code or customer-contact policy. Never send a customer message. Use verified_inventory_snapshot, business_policy, owner-approved knowledge, active commands and the customer message as authoritative. A price, count or shipping range that appears in those sources IS verified even if it is not repeated in the latest message. Only flag a real contradiction or an amount absent from ALL verified sources.
Return JSON only:
{"decision":"approve|reject|human","target":"sales|work","report":"independent supervisor audit","directive":"one concise internal directive, or empty","evidence":"specific evidence and unresolved risk","supersede_command_id":number|null,"confidence":0-1}`;

export async function runSupervisorAgent(input: { jobId?: number; question?: string; actor: string }) {
  const { enabled } = await import('../agent-control');
  if (!await enabled('supervisor')) throw new Error('Enable Supervisor AI first');
  let job = input.jobId ? await workflowJob(Number(input.jobId)) : null;
  if (!job) {
    const id = await createWorkflowJob({
      title: input.question ? `Independent Supervisor review: ${String(input.question).slice(0, 75)}` : 'Independent Supervisor governance review',
      question: String(input.question || 'Audit both agents independently and issue only a safe directive or require human approval.').slice(0, 2000),
      source_agent: 'supervisor', status: 'supervisor_review', priority: 65, created_by: input.actor,
    });
    job = await workflowJob(id);
  }
  if (!job) throw new Error('Supervisor task not found');
  if (!['supervisor_review','human_required'].includes(job.status)) throw new Error('This task is not waiting for Supervisor review');

  const context = await workflowEvidence(job, 'supervisor');
  const supervisorPlaybook = await agentPlaybook('supervisor').catch(() => '');
  const supSystem = SUPERVISOR_SYSTEM + (supervisorPlaybook ? '\n\nDEDICATED SUPERVISOR PLAYBOOK:\n' + supervisorPlaybook : '');
  let decision = await callAgentJson<any>({ system: supSystem, context, temperature: 0.05, maxTokens: 750 }).catch(() => null);
  if (!decision) {
    decision = {
      decision: 'human',
      target: 'sales',
      report: 'Supervisor fallback: the AI provider or independent verification is unavailable, so human approval is required.',
      directive: '',
      evidence: job.work_report || job.sales_report || 'No verified evidence available to Supervisor.',
      confidence: 0.3,
    };
  }
  const requested = ['approve','reject','human'].includes(String(decision.decision)) ? String(decision.decision) : 'human';
  const target = ['sales','work'].includes(String(decision.target)) ? String(decision.target) : 'sales';
  const directive = String(decision.directive || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  const supersedeCommandId = Number(decision.supersede_command_id || 0) || null;
  const report = String(decision.report || 'No Supervisor report returned.').slice(0, 8000);
  const evidence = String(decision.evidence || '').slice(0, 1000);

  if (requested === 'reject') {
    await updateWorkflowJob(job.id, { status: 'rejected', supervisor_decision: 'rejected', supervisor_report: report, supervisor_directive: directive || null, supervisor_target: target });
    await workflowEvent(job.id, 'supervisor', 'reject', 'rejected', report, input.actor);
    return { jobId: job.id, decision: 'rejected', status: 'rejected', executed: false, report };
  }

  if (requested === 'approve') {
    const unsafe = instructionSafetyError(directive);
    const blocked = workDirectiveAllowed(directive);
    if (directive && !unsafe && !blocked) {
      try {
        const { createGuidance } = await import('../agent-control');
        const guidanceId = await createGuidance('supervisor', target as 'sales' | 'work', directive, evidence || report, input.actor, true, {
          executionMode:target==='work'?'task':'guidance',
          kind:target==='work'?'supervisor_task':undefined,
          completionCondition:target==='work'?'Work must execute the commanded review/task and record a verified result.':'Sales must apply the directive in a verified reply.',
          supersedesId:supersedeCommandId,
          scopeType:job.customer_id?'customer':'global',
          customerId:job.customer_id,
          conversationId:job.conversation_id,
          reason:`Supervisor audit: ${report}`.slice(0,2000),
          priority:job.priority,
          persistent:!job.customer_id&&target!=='work',
          expiresAt:job.customer_id?new Date(Date.now()+7*86400000):null,
        });
        if (job.conversation_id) { try { const cs = await import('../conversation-state'); await cs.clearSupervisorWaitingForStaff(Number(job.conversation_id)); } catch {} }
        await updateWorkflowJob(job.id, {
          status: 'completed', supervisor_decision: 'approved', supervisor_report: report, supervisor_directive: directive, supervisor_target: target,
        });
        await workflowEvent(job.id, 'supervisor', 'execute_directive', 'completed',
          `Guidance #${guidanceId} -> ${target}: ${directive}`, input.actor);
        return { jobId: job.id, decision: 'approved', status: 'completed', executed: true, guidanceId, target, directive, report };
      } catch (e: any) {
        const humanReport = `${report}\nSupervisor execution failed: ${String(e?.message || e).slice(0, 300)}`;
        await updateWorkflowJob(job.id, {
          status: 'human_required', supervisor_decision: 'human_required', supervisor_report: humanReport,
          supervisor_directive: directive || null, supervisor_target: target,
        });
        await workflowEvent(job.id, 'supervisor', 'human_handoff', 'human_required', humanReport, input.actor);
        return { jobId: job.id, decision: 'human_required', status: 'human_required', executed: false, report: humanReport };
      }
    }
    const humanReport = `${report}\nSupervisor did not execute the proposed directive: ${unsafe || blocked || 'directive was empty'}`;
    await updateWorkflowJob(job.id, {
      status: 'human_required', supervisor_decision: 'human_required', supervisor_report: humanReport,
      supervisor_directive: directive || null, supervisor_target: target,
    });
    await workflowEvent(job.id, 'supervisor', 'human_handoff', 'human_required', humanReport, input.actor);
    return { jobId: job.id, decision: 'human_required', status: 'human_required', executed: false, report: humanReport };
  }

  await updateWorkflowJob(job.id, {
    status: 'human_required', supervisor_decision: 'human_required', supervisor_report: report, supervisor_directive: directive || null, supervisor_target: target,
  });
  if (job.conversation_id) { try { const cs = await import('../conversation-state'); await cs.markSupervisorWaitingForStaff(Number(job.conversation_id), report || 'Supervisor requires a human decision.'); } catch {} }
  await workflowEvent(job.id, 'supervisor', 'human_handoff', 'human_required', report, input.actor);
  return { jobId: job.id, decision: 'human_required', status: 'human_required', executed: false, report };
}
