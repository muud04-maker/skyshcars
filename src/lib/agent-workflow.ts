/*
  Shared workflow storage and evidence assembly for four independent workers:
  Sales AI -> Work Agent -> Supervisor AI -> Human Agent.
  The workers do not share one prompt or one execution path. Each has its own module and command.
*/
import { db, one, rows } from './db';
import { redactSensitiveText } from './conversations';
import { instructionSafetyError } from './knowledge';
import { ensureCustomerQualificationSchema } from './customer-qualification';

export type WorkflowStatus = 'sales_submitted' | 'work_review' | 'supervisor_review' | 'human_required' | 'human_review' | 'completed' | 'rejected';
export type WorkflowJob = {
  id: number;
  customer_id: number | null;
  conversation_id: number | null;
  title: string;
  question: string;
  source_agent: string;
  status: WorkflowStatus;
  priority: number;
  sales_report: string | null;
  sales_action: string | null;
  sales_directive: string | null;
  work_decision: string | null;
  work_report: string | null;
  work_directive: string | null;
  supervisor_decision: string | null;
  supervisor_report: string | null;
  supervisor_directive: string | null;
  supervisor_target: string | null;
  human_decision: string | null;
  human_note: string | null;
  assigned_to: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

let ready: Promise<void> | null = null;
export function ensureAgentWorkflowSchema() {
  if (!ready) ready = (async () => {
    await ensureCustomerQualificationSchema();
    await db().execute(`CREATE TABLE IF NOT EXISTS agent_workflow_jobs (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      customer_id BIGINT UNSIGNED NULL,
      conversation_id BIGINT UNSIGNED NULL,
      title VARCHAR(255) NOT NULL,
      question TEXT NULL,
      source_agent VARCHAR(30) NOT NULL,
      status VARCHAR(30) NOT NULL DEFAULT 'sales_submitted',
      priority TINYINT UNSIGNED NOT NULL DEFAULT 50,
      sales_report TEXT NULL,
      sales_action VARCHAR(60) NULL,
      sales_directive TEXT NULL,
      work_decision VARCHAR(30) NULL,
      work_report TEXT NULL,
      work_directive TEXT NULL,
      supervisor_decision VARCHAR(30) NULL,
      supervisor_report TEXT NULL,
      supervisor_directive TEXT NULL,
      supervisor_target VARCHAR(20) NULL,
      human_decision VARCHAR(30) NULL,
      human_note TEXT NULL,
      assigned_to VARCHAR(191) NULL,
      created_by VARCHAR(191) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_workflow_status(status,priority,id),
      INDEX idx_workflow_customer(customer_id,id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    try { await db().execute('ALTER TABLE agent_workflow_jobs ADD COLUMN supervisor_target VARCHAR(20) NULL AFTER supervisor_directive'); }
    catch(e:any){ if(e?.code!=='ER_DUP_FIELDNAME') throw e; }
    try { await db().execute('ALTER TABLE agent_workflow_jobs ADD COLUMN conversation_id BIGINT UNSIGNED NULL AFTER customer_id'); }
    catch(e:any){ if(e?.code!=='ER_DUP_FIELDNAME') throw e; }
    await db().execute(`CREATE TABLE IF NOT EXISTS agent_workflow_events (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      job_id BIGINT UNSIGNED NOT NULL,
      agent VARCHAR(30) NOT NULL,
      action VARCHAR(50) NOT NULL,
      status VARCHAR(30) NOT NULL,
      body TEXT NULL,
      actor VARCHAR(191) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_workflow_event_job(job_id,id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e => { ready = null; throw e; });
  return ready;
}

export async function createWorkflowJob(input: Partial<WorkflowJob> & { title: string; source_agent: string }) {
  await ensureAgentWorkflowSchema();
  const [result]: any = await db().execute(`INSERT INTO agent_workflow_jobs
    (customer_id,conversation_id,title,question,source_agent,status,priority,sales_report,sales_action,sales_directive,created_by)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    [input.customer_id || null, input.conversation_id || null, String(input.title || 'Agent task').slice(0, 255), String(input.question || '').slice(0, 2000),
      input.source_agent, input.status || 'sales_submitted', Math.max(0, Math.min(100, Number(input.priority) || 50)),
      input.sales_report || null, input.sales_action || null, input.sales_directive || null, input.created_by || null]);
  const id = Number(result.insertId);
  await workflowEvent(id, input.source_agent, 'created', input.status || 'sales_submitted', input.sales_report || '', input.created_by || null);
  return id;
}

export async function workflowJob(id: number) {
  await ensureAgentWorkflowSchema();
  const row = await one<any>('SELECT * FROM agent_workflow_jobs WHERE id=? LIMIT 1', [Number(id)]);
  return row ? { ...row, id: Number(row.id), customer_id: row.customer_id ? Number(row.customer_id) : null, conversation_id: row.conversation_id ? Number(row.conversation_id) : null } as WorkflowJob : null;
}

export async function workflowJobs(opts: { status?: string; limit?: number; customerId?: number } = {}) {
  await ensureAgentWorkflowSchema();
  const limit = Math.max(1, Math.min(200, Number(opts.limit) || 50));
  const where: string[] = [], args: any[] = [];
  if (opts.status) {
    const statuses = opts.status.split(',').map(s => s.trim()).filter(Boolean);
    where.push(`status IN (${statuses.map(() => '?').join(',')})`); args.push(...statuses);
  }
  if (opts.customerId) { where.push('customer_id=?'); args.push(Number(opts.customerId)); }
  return (await rows<any>(`SELECT * FROM agent_workflow_jobs ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY priority DESC,id DESC LIMIT ${limit}`, args)).map(row => ({
      ...row, id: Number(row.id), customer_id: row.customer_id ? Number(row.customer_id) : null, conversation_id: row.conversation_id ? Number(row.conversation_id) : null,
    })) as WorkflowJob[];
}

export async function updateWorkflowJob(id: number, patch: Record<string, unknown>) {
  await ensureAgentWorkflowSchema();
  const allowed = ['status','priority','sales_report','sales_action','sales_directive','work_decision','work_report','work_directive',
    'supervisor_decision','supervisor_report','supervisor_directive','supervisor_target','human_decision','human_note','assigned_to'];
  const keys = Object.keys(patch).filter(k => allowed.includes(k));
  if (!keys.length) return;
  await db().execute(`UPDATE agent_workflow_jobs SET ${keys.map(k => `${k}=?`).join(',')} WHERE id=?`,
    [...keys.map(k => patch[k] == null ? null : String(patch[k]).slice(0, 8000)), Number(id)]);
}

export async function workflowEvent(jobId: number, agent: string, action: string, status: string, body = '', actor: string | null = null) {
  await db().execute('INSERT INTO agent_workflow_events(job_id,agent,action,status,body,actor) VALUES(?,?,?,?,?,?)',
    [Number(jobId), agent, action, status, String(body || '').slice(0, 8000), actor ? String(actor).slice(0, 191) : null]).catch(() => null);
}

export async function workflowEvents(jobId: number) {
  await ensureAgentWorkflowSchema();
  return rows<any>('SELECT id,agent,action,status,body,actor,created_at FROM agent_workflow_events WHERE job_id=? ORDER BY id DESC LIMIT 100', [jobId]);
}

/** Work may execute internal Sales guidance, never customer sends, pricing, consent, payment or stock mutation. */
export function workDirectiveAllowed(value: unknown) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 1000) return 'Directive is empty or too long';
  const unsafe = instructionSafetyError(text);
  if (unsafe) return unsafe;
  if (/\b(send|message|contact|text|whatsapp|email|call)\s+(the\s+)?customer\b/i.test(text)) return 'Work cannot send or directly contact a customer';
  if (/\b(change|override|ignore|lower|raise|set)\b.{0,35}\b(price|consent|opt.?in|opt.?out|payment|refund|stock|availability)\b/i.test(text)) return 'Work cannot change prices, consent, payment or stock';
  if (/\b(mark|set)\b.{0,25}\b(sold|reserved|available|hidden)\b/i.test(text)) return 'Work cannot change vehicle status';
  if (/\b(approve|authorize|release|transfer|refund)\b.{0,30}\b(payment|money|order|bank)\b/i.test(text)) return 'Work cannot authorize financial actions';
  return null;
}

export async function workflowEvidence(job: WorkflowJob | null, perspective: 'sales' | 'work' | 'supervisor') {
  const facts = await import('./agent-control').then(m => m.snapshot())
    .catch(() => ({ collectedAt: new Date().toISOString(), metrics: {}, stockIssues: [], errorTypes: [], source: 'unavailable' }));
  const [qualifications, inventoryIssues, policy, activeCommands] = await Promise.all([
    rows<any>(`SELECT customer_id,score,band,label,wants_to_buy,do_not_contact,summary,history_count
      FROM customer_qualifications ORDER BY score DESC LIMIT ${perspective === 'sales' ? 12 : perspective === 'work' ? 20 : 10}`).catch(() => []),
    rows<any>(`SELECT COUNT(*) missing_photo FROM vehicles v WHERE v.status='available'
      AND NOT EXISTS(SELECT 1 FROM vehicle_media m WHERE m.vehicle_id=v.id AND m.media_type='image' AND m.review_status='approved')`).catch(() => []),
    one<any>('SELECT auto_coaching,auto_dispatch,auto_approve_high,supervisor_hold FROM agent_work_policy WHERE id=1').catch(() => null),
    rows<any>(`SELECT id,source,target,authority_level,scope_type,customer_id,conversation_id,body,reason,priority,status,applied_at,verification_result
      FROM agent_control_guidance WHERE status='active' AND (expires_at IS NULL OR expires_at>NOW())
        ${job?.customer_id?'AND (scope_type=\'global\' OR (scope_type=\'customer\' AND customer_id=?) OR (scope_type=\'conversation\' AND conversation_id IN (SELECT id FROM conversations WHERE customer_id=?)))':''}
      ORDER BY priority DESC,id DESC LIMIT 20`,job?.customer_id?[job.customer_id,job.customer_id]:[]).catch(() => []),
  ]);
  let customer: any = null, messages: any[] = [], qualification: any = null;
  if (job?.customer_id) {
    const [detail, q] = await Promise.all([
      import('./customer-context').then(m => m.customer360(Number(job.customer_id))).catch(() => null),
      one<any>('SELECT score,band,label,wants_to_buy,signals,summary,next_action,history_count,country FROM customer_qualifications WHERE customer_id=? LIMIT 1', [job.customer_id]).catch(() => null),
    ]);
    customer = detail ? {
      id: detail.customer.id, name: detail.customer.full_name, country: detail.customer.country,
      language: detail.customer.preferred_language, facts: detail.preferences, quotes: detail.quotes.slice(0, 8),
      current_vehicle: detail.current_interest, stats: detail.stats, memory: detail.memory?.summary || null,
    } : null;
    qualification = q;
    messages = (await rows<any>(`SELECT m.sender,m.direction,m.body,m.created_at FROM messages m JOIN conversations c ON c.id=m.conversation_id
      WHERE c.customer_id=? ORDER BY m.id DESC LIMIT 200`, [job.customer_id]).catch(() => []))
      .reverse().map(m => ({ sender: m.sender, direction: m.direction, body: redactSensitiveText(m.body).slice(0, 1200), at: m.created_at }));
  }
  const sharedQuery = [job?.question, job?.title, (customer as any)?.country, ...messages.slice(-5).map((m:any)=>String(m.body||''))].filter(Boolean).join(' ').slice(0, 2000);
  let ownerSalesExamples:any[]=[];
  try { const sp=await import('./staff-playbook'); const refs=await sp.staffReferences(sharedQuery||'price discount shipping last price', undefined, 6); ownerSalesExamples=refs.map(r=>({customer:r.q,owner_reply:r.a})); if(!ownerSalesExamples.length) ownerSalesExamples=(await sp.recentStaffReferences(6)).map(r=>({customer:r.q,owner_reply:r.a})); } catch {}
  let partnerContext=''; try { partnerContext=await import('./partners').then(m=>m.partnerContextForSales(sharedQuery||'Ghana Tema shipping')).catch(()=>''); } catch {}
  let ownerKnowledge:any[]=[]; try { const k=await import('./knowledge'); ownerKnowledge=((await k.activeKnowledge(8, sharedQuery||'discount shipping price last price')) as any[]).map((x:any)=>({id:x.id,title:x.title,content:String(x.content||'').slice(0,1400),scope:x.scope||'general',version:x.version||1})); } catch {}
  let verifiedInventory:any=null;
  let businessPolicy:any=null;
  try {
    const cars:any[]=await import('./ai-catalog').then(m=>m.loadAiCars(400));
    const groups:any={};
    for(const c of cars){const k=String(c.category||'other'); (groups[k]??=[]).push(c);}
    const summarize=(g:any[])=>({count:g.length,cheapest:g.slice().sort((a,b)=>Number(a.price_usd||1e12)-Number(b.price_usd||1e12)).slice(0,3).map((v:any)=>({stock:v.stock_no,title:[v.model_year,v.brand,v.model,v.trim_name].filter(Boolean).join(' '),price_usd:Number(v.price_usd||0)})),newest:g.slice().sort((a,b)=>new Date(b.created_at||0).getTime()-new Date(a.created_at||0).getTime()).slice(0,5).map((v:any)=>({stock:v.stock_no,title:[v.model_year,v.brand,v.model,v.trim_name].filter(Boolean).join(' '),price_usd:Number(v.price_usd||0)}))});
    const stocks=[...new Set((sharedQuery.match(/\b(?:A\d{3,}|SC\d{3,}|SKY-[A-Z0-9-]{4,})\b/g)||[]).map(x=>x.toUpperCase()))].slice(0,20);
    verifiedInventory={total:cars.length,by_category:Object.fromEntries(Object.entries(groups).map(([k,g]:any)=>[k,summarize(g)])),cited_stock_records:cars.filter((v:any)=>stocks.includes(String(v.stock_no||'').toUpperCase())).map((v:any)=>({stock:v.stock_no,title:[v.model_year,v.brand,v.model,v.trim_name].filter(Boolean).join(' '),price_usd:Number(v.price_usd||0),status:v.status,year:v.model_year,category:v.category}))};
  } catch {}
  try { businessPolicy=await import('./business-policy').then(m=>m.getBusinessPolicy()); } catch {}
  const negotiationPolicy=(await import('./negotiation-policy')).negotiationPolicyNote();
  return {
    job: job ? {
      id: job.id, conversation_id: job.conversation_id, title: job.title, question: job.question, status: job.status, priority: job.priority,
      sales_report: job.sales_report, sales_action: job.sales_action, sales_directive: job.sales_directive,
      work_decision: job.work_decision, work_report: job.work_report, work_directive: job.work_directive,
      supervisor_decision: job.supervisor_decision, supervisor_report: job.supervisor_report,
    } : null,
    business: {
      metrics: facts.metrics, inventory_issues: facts.stockIssues || [], missing_photo_count: Number(inventoryIssues?.[0]?.missing_photo || 0),
      followup_template_configured: !!(process.env.WORK_AGENT_FOLLOWUP_TEMPLATE_NAME && process.env.WORK_AGENT_FOLLOWUP_TEMPLATE_BODY),
      review_template_configured: !!(process.env.WORK_AGENT_REVIEW_TEMPLATE_NAME && process.env.WORK_AGENT_REVIEW_TEMPLATE_BODY),
      automatic_coaching_enabled: !!Number(policy?.auto_coaching),
      automatic_supervisor_approval_enabled: !!Number(policy?.auto_approve_high),
      scheduled_sending_enabled: !!Number(policy?.auto_dispatch),
      supervisor_hold: !!Number(policy?.supervisor_hold),
    },
    priority_customers: qualifications.map(q => ({ ...q, customer_id: Number(q.customer_id), score: Number(q.score), history_count: Number(q.history_count) })),
    customer, qualification, conversation_history: messages,
    active_commands: activeCommands.map(c=>({ ...c,id:Number(c.id),customer_id:c.customer_id==null?null:Number(c.customer_id),conversation_id:c.conversation_id==null?null:Number(c.conversation_id),priority:Number(c.priority||50) })),
    owner_sales_examples: ownerSalesExamples,
    owner_approved_knowledge: ownerKnowledge,
    negotiation_policy: negotiationPolicy,
    business_policy: businessPolicy,
    verified_inventory_snapshot: verifiedInventory,
    verified_partner_context: partnerContext,
  };
}
