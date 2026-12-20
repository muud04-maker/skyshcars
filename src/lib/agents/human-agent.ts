/*
  Human Agent: the authenticated exception handler. It owns tasks that Sales, Work or Supervisor
  declined, hesitated on, or could not safely execute. No model is called for this worker.
*/
import { db, rows } from '../db';
import { redactSensitiveText } from '../conversations';
import {
  ensureAgentWorkflowSchema, updateWorkflowJob, workflowEvent, workflowEvents, workflowJob, workDirectiveAllowed,
} from '../agent-workflow';

export async function humanAgentQueue(status = 'human_required', limit = 100) {
  await ensureAgentWorkflowSchema();
  const wanted = String(status || 'human_required').split(',').filter(s => ['human_required','human_review','completed','rejected'].includes(s));
  const statuses = wanted.length ? wanted : ['human_required'];
  return rows<any>(`SELECT j.*,c.full_name,c.phone,c.country,c.preferred_language,q.score priority_score,q.label priority_label,q.summary priority_summary
    FROM agent_workflow_jobs j LEFT JOIN customers c ON c.id=j.customer_id
    LEFT JOIN customer_qualifications q ON q.customer_id=j.customer_id
    WHERE j.status IN (${statuses.map(() => '?').join(',')})
    ORDER BY CASE j.status WHEN 'human_required' THEN 0 WHEN 'human_review' THEN 1 ELSE 2 END,j.priority DESC,j.id DESC
    LIMIT ${Math.max(1, Math.min(200, Number(limit) || 100))}`, statuses).then(list => list.map(row => ({
      ...row, id: Number(row.id), customer_id: row.customer_id ? Number(row.customer_id) : null,
    })));
}

export async function humanAgentDetail(id: number) {
  await ensureAgentWorkflowSchema();
  const job = await workflowJob(id);
  if (!job) throw new Error('Human task not found');
  const [events, customer, history, qualification] = await Promise.all([
    workflowEvents(id),
    job.customer_id ? import('../customer-context').then(m => m.customer360(Number(job.customer_id))).catch(() => null) : Promise.resolve(null),
    job.customer_id ? rows<any>(`SELECT m.id,m.sender,m.direction,m.message_type,m.body,m.created_at,c.channel
      FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.customer_id=? ORDER BY m.id DESC LIMIT 200`, [job.customer_id]).catch(() => []) : Promise.resolve([]),
    job.customer_id ? rows<any>('SELECT score,band,label,wants_to_buy,signals,summary,next_action,history_count,country FROM customer_qualifications WHERE customer_id=? LIMIT 1', [job.customer_id]).catch(() => []) : Promise.resolve([]),
  ]);
  return { job, events, qualification: qualification?.[0] || null, history: history.reverse().map((m: any) => ({
    ...m, body: redactSensitiveText(m.body),
  })), customer: customer ? {
    id: customer.customer.id, name: customer.customer.full_name, phone: customer.customer.phone,
    country: customer.customer.country, language: customer.customer.preferred_language,
    facts: customer.preferences, quotes: customer.quotes.slice(0, 10), current_vehicle: customer.current_interest,
    memory: customer.memory?.summary || null,
  } : null };
}

export async function claimHumanTask(id: number, actor: string) {
  await ensureAgentWorkflowSchema();
  const [result]: any = await db().execute("UPDATE agent_workflow_jobs SET status='human_review',assigned_to=? WHERE id=? AND status='human_required'",
    [String(actor).slice(0, 191), Number(id)]);
  if (!result.affectedRows) throw new Error('Task is not waiting for a human claim');
  await workflowEvent(id, 'human', 'claim', 'human_review', 'Human team member took ownership.', actor);
  return { ok: true, id, status: 'human_review', assigned_to: actor };
}

export async function resolveHumanTask(input: {
  id: number; decision: 'approve' | 'reject' | 'resolved'; note: string; directive?: string; target?: string; actor: string;
}) {
  await ensureAgentWorkflowSchema();
  const job = await workflowJob(input.id);
  if (!job) throw new Error('Human task not found');
  if (!['human_required','human_review'].includes(job.status)) throw new Error('Task is already resolved or not assigned to Human Agent');
  const note = String(input.note || '').trim().slice(0, 2000);
  if (!note) throw new Error('Add a short human decision note');
  let guidanceId: number | null = null;
  if (input.decision === 'approve') {
    const directive = String(input.directive || job.supervisor_directive || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
    const blocked = workDirectiveAllowed(directive);
    if (!directive || blocked) throw new Error(blocked || 'Add a safe internal directive before approving');
    const target = input.target === 'work' ? 'work' : job.supervisor_target === 'work' ? 'work' : 'sales';
    const { createGuidance } = await import('../agent-control');
    guidanceId = await createGuidance('owner', target, directive, `Human decision: ${note}`, input.actor, true, {
      scopeType:job.customer_id?'customer':'global',customerId:job.customer_id,conversationId:job.conversation_id,
      reason:note,priority:95,expiresAt:job.customer_id?new Date(Date.now()+7*86400000):null,
      completionCondition:target==='work'?'Work must execute this Human task and record the result.':'Sales AI must apply this Human instruction in a verified reply.',
      executionMode:target==='work'?'task':'guidance',persistent:!job.customer_id&&target!=='work',
      kind:target==='work'?'human_task':'human_command',
    });
  }
  const status = input.decision === 'reject' ? 'rejected' : 'completed';
  await updateWorkflowJob(job.id, {
    status, human_decision: input.decision, human_note: note, assigned_to: input.actor,
  });
  await workflowEvent(job.id, 'human', `decision_${input.decision}`, status,
    `${note}${guidanceId ? ` | Active human guidance #${guidanceId}` : ''}`, input.actor);
  return { ok: true, id: job.id, status, human_decision: input.decision, guidanceId };
}
