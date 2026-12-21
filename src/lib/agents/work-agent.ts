import { agentPlaybook } from '../agent-playbooks';
import { callAgentJson } from './model';
import {
  createWorkflowJob, updateWorkflowJob, workflowEvidence, workflowEvent, workflowJob, workDirectiveAllowed,
} from '../agent-workflow';
import { rows, one } from '../db';

/**
 * Synchronize only deterministic, human-entered verified partner coverage into the existing
 * versioned approved-knowledge mechanism. No model output is promoted as business knowledge.
 */
export async function syncVerifiedPartnerKnowledge(actor: string) {
  const partners = await rows<any>(`SELECT name,company,partner_type,country,service_countries,categories,brands,customer_summary
    FROM skycars_partners WHERE active=1 AND TRIM(COALESCE(customer_summary,''))<>'' ORDER BY country,name LIMIT 100`).catch(() => []);
  if (!partners.length) return { updated: false, reason: 'No verified partner summaries' };
  const content = 'Verified partner coverage recorded by the Sky Cars administrator. Use only for matching country, category and service coverage; do not reveal private contact details or promise unverified availability:\n' +
    partners.map(p => `- ${[p.company || p.name, p.partner_type, p.country, p.service_countries ? `serves ${p.service_countries}` : '', p.categories ? `categories ${p.categories}` : '', p.brands ? `brands ${p.brands}` : '', p.customer_summary].filter(Boolean).join(' | ')}`).join('\n');
  const knowledge = await import('../knowledge');
  await knowledge.ensureAiKnowledgeSchema();
  // createInstruction stores source='ai_training_center' for every knowledge row. The old lookup
  // filtered on the old work_verified_partner_sync source value and never found its own row → one duplicate
  // "Verified partner coverage" entry every minute (388 copies by 09:00 UTC on 21 Dec).
  const existing = await one<any>("SELECT id,content FROM ai_knowledge WHERE title='Verified partner coverage' AND scope='shipping' AND active=1 ORDER BY id DESC LIMIT 1");
  if (existing && String(existing.content || '').trim() === content.trim()) return { updated: false, id: Number(existing.id) };
  if (existing) {
    const updated = await knowledge.updateInstruction(Number(existing.id), {
      title: 'Verified partner coverage', content, scope: 'shipping', priority: 7,
    }, actor, true);
    return { updated: true, id: Number(updated.id), version: Number(updated.version) };
  }
  const created = await knowledge.createInstruction({
    title: 'Verified partner coverage', content, scope: 'shipping', priority: 7,
  }, actor, true);
  return { updated: true, id: Number(created.id), version: Number(created.version) };
}

export const WORK_SYSTEM = `You are Work Agent AI, Sky Cars' independent operations manager and direct manager of Sales AI under Supervisor AI.
You receive Sales AI's presentation and independently challenge it using inventory, customer history, consent, templates, staffing and operational evidence. Do not assume Sales is correct. Also study owner_sales_examples (the owner's real customer replies), use negotiation_policy as the only discount authority (max USD 100 off the vehicle price), and use customer_summary or verified_partner_context for shipping-partner coverage. Never invent partner contacts or coverage.
You may:
1. approve or modify one INTERNAL Sales AI instruction when it is safe, specific and supported by evidence; it will activate immediately for Sales AI;
2. reject a weak proposal and provide your own internal Sales instruction if useful;
3. escalate to Supervisor AI when evidence conflicts, the action is high-risk, outside Work authority, or cannot be verified.
QUALITY AUDIT MODE: when the job question contains "reply_quality_review", inspect the last sent Sales reply against the customer's actual question, conversation context, verified inventory and the budget the customer stated. A price range like 2000-3000 is a BUDGET, never a model year. Check the right model/year, available status, amounts, language and current guidance. If the reply is correct and genuinely answers the customer: return decision "reject" with report starting "QA PASS:" and an empty directive — a passing reply must NOT get guidance. If it is wrong, incomplete or unhelpful: return "modify" with ONE concrete customer-specific directive containing the correct answer and how to repair it in Sales' next reply; report must start "QA FAIL:". If the facts cannot be verified, escalate to Supervisor instead of guessing. Never turn a one-customer QA finding into a global rule. Use verified_inventory_snapshot and business_policy as authoritative: a stock price/count that appears there IS verified, even if it is not in the conversation. Never call a price/count unverified merely because a short reply did not list its listing; only flag a real contradiction or an amount absent from ALL verified sources.

You cannot send or contact customers, approve prices/payments/refunds, change stock, consent, authentication, secrets, code or Supervisor settings.
Return JSON only:
{"decision":"approve|modify|reject|escalate","report":"your independent review","directive":"one concise internal Sales AI instruction, or empty","evidence":"specific supporting evidence","confidence":0-1}`;

export async function runWorkAgent(input: { jobId?: number; question?: string; actor: string }) {
  const { enabled } = await import('../agent-control');
  if (!await enabled('work')) throw new Error('Enable Work Agent AI first');
  const verifiedKnowledgeSync=await syncVerifiedPartnerKnowledge(input.actor).catch(()=>({updated:false}));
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
  const workPlaybook = await agentPlaybook('work').catch(() => '');
  const workSystem = WORK_SYSTEM + (workPlaybook ? '\n\nDEDICATED WORK PLAYBOOK:\n' + workPlaybook : '');
  let decision = await callAgentJson<any>({ system: workSystem, context, temperature: 0.1, maxTokens: 700 }).catch(() => null);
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
        guidanceId = await createGuidance('work', 'sales', directive, evidence || report, input.actor, true, {
          scopeType: job.customer_id ? 'customer' : 'global',
          customerId: job.customer_id,
          conversationId: job.conversation_id,
          reason: `Work decision: ${report}`.slice(0, 2000),
          priority: job.priority,
          expiresAt: job.customer_id ? new Date(Date.now() + 7 * 86400000) : null,
          completionCondition: job.customer_id
            ? 'Completed after Sales AI applies this customer-specific instruction and the next relevant reply is verified.'
            : 'Persistent Sales AI operating instruction; verified after successful replies.',
          persistent: !job.customer_id,
          kind: job.customer_id ? 'customer_correction' : 'work_command',
        });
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
  return { jobId: job.id, decision: requested, executed: true, status: 'completed', guidanceId, report, directive, verifiedKnowledgeSync };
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
