import { agentPlaybook } from '../agent-playbooks';
import { callAgentJson } from './model';
import { createWorkflowJob, workflowEvidence, workflowEvent } from '../agent-workflow';
import { instructionSafetyError } from '../knowledge';

export const SALES_SYSTEM = `You are Sales AI, the customer-conversion specialist and the first worker in Sky Cars' independent agent workflow.
Your job is to PRESENT one concrete sales performance improvement or one customer opportunity that deserves Work Agent review.
Use only the supplied MySQL evidence. Look at the customer's complete recorded conversation, buying signals, country, current vehicle, quotes, missed questions, unanswered messages and reply quality.
Never claim to know private thoughts. Never invent stock, prices, shipping promises, payment approval or consent. Never send or promise to send a customer message yourself.
Return JSON only:
{"title":"short task title","customer_id":number|null,"priority":0-100,"report":"evidence-based presentation","action":"priority_customer_followup|improve_sales_reply|clarify_customer_need","directive":"one concise instruction Work Agent can review and, if safe, activate for Sales AI","evidence":"specific metric or message evidence","confidence":0-1}`;

export async function runSalesAgent(input: { question?: string; customerId?: number; actor: string }) {
  const context = await workflowEvidence(null, 'sales');
  if (input.customerId) {
    const detail = await import('../customer-context').then(m => m.customer360(Number(input.customerId))).catch(() => null);
    if (detail) (context as any).focused_customer = {
      id: detail.customer.id, country: detail.customer.country, facts: detail.preferences,
      quotes: detail.quotes.slice(0, 8), current_vehicle: detail.current_interest,
    };
    const history = await import('../db').then(m => m.rows<any>(`SELECT m.sender,m.direction,m.body,m.created_at
      FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.customer_id=? ORDER BY m.id DESC LIMIT 200`, [input.customerId])).catch(() => []);
    (context as any).focused_history = history.reverse().map((m: any) => ({
      sender: m.sender, direction: m.direction, body: String(m.body || '').slice(0, 1200), at: m.created_at,
    }));
  }
  (context as any).owner_request = String(input.question || 'Review current sales performance and present the most important improvement.').slice(0, 1000);

  let proposal: any = null;
  try {
    proposal = await callAgentJson({ system: (await agentPlaybook('sales'))+'\n'+SALES_SYSTEM, context, temperature: 0.25, maxTokens: 700 });
  } catch (e: any) {
    const top = (context.priority_customers || [])[0];
    proposal = {
      title: top ? `Sales priority review for customer #${top.customer_id}` : 'Sales conversion review',
      customer_id: top?.customer_id || input.customerId || null,
      priority: top?.score || 55,
      report: top ? `Sales analysis fallback: customer #${top.customer_id} has purchase priority ${top.score}/100. ${top.summary || ''}` : 'Sales analysis fallback: no high-priority customer record is available yet.',
      action: 'improve_sales_reply',
      directive: top ? 'Review the latest unanswered customer question and any existing sales reply before composing. Answer the current question, use only verified facts and request human help when the answer is not in the records.' : 'Review the latest customer question and any existing sales reply before composing. Answer the current question and request human help when the answer is not in the records.',
      evidence: `provider_fallback:${String(e?.message || 'AI unavailable').slice(0, 100)}`,
      confidence: 0.5,
    };
  }
  const directive = String(proposal.directive || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  const unsafe = instructionSafetyError(directive);
  const customerId = Number(proposal.customer_id || input.customerId || 0) || null;
  const jobId = await createWorkflowJob({
    customer_id: customerId,
    title: String(proposal.title || 'Sales presentation').slice(0, 255),
    question: String(input.question || proposal.report || '').slice(0, 2000),
    source_agent: 'sales',
    status: 'work_review',
    priority: Number(proposal.priority || 50),
    sales_report: String(proposal.report || '').slice(0, 8000),
    sales_action: String(proposal.action || 'improve_sales_reply').slice(0, 60),
    sales_directive: unsafe ? '' : directive,
    created_by: input.actor,
  });
  await workflowEvent(jobId, 'sales', 'present', unsafe ? 'needs_work_revision' : 'work_review',
    unsafe ? `Sales directive rejected by safety validation: ${unsafe}` : directive, input.actor);
  return { jobId, status: 'work_review', proposal, safetyIssue: unsafe || null };
}
