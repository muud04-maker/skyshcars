/*
  Event-driven autonomous supervision.
  Simple deterministic failures are corrected immediately with DB writes only.
  Ambiguous events are queued once, deduplicated by source event, then processed by Work/Supervisor
  under cooldowns and daily token-cost budgets. Normal customer replies create no AI supervision call.
*/
import { db, one, rows } from './db';
import {
  classifyAgentEvent, customerCorrectionForSignal, type SupervisionSignal,
} from './automatic-supervision-rules';
import { createGuidance, enabled } from './agent-control';
import { createWorkflowJob, updateWorkflowJob, workflowJob } from './agent-workflow';
import { runWorkAgent } from './agents/work-agent';
import { runSupervisorAgent } from './agents/supervisor-agent';
import { isAutomationPaused } from './automation-pause';

let ready: Promise<void> | null = null;
export function ensureAutomaticSupervisionSchema() {
  if (!ready) ready = (async () => {
    await db().execute(`CREATE TABLE IF NOT EXISTS agent_supervision_queue (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      source_event_id BIGINT UNSIGNED NULL,
      conversation_id BIGINT UNSIGNED NULL,
      customer_id BIGINT UNSIGNED NULL,
      event_type VARCHAR(80) NOT NULL,
      event_status VARCHAR(40) NULL,
      details TEXT NULL,
      issue_type VARCHAR(60) NOT NULL,
      severity VARCHAR(20) NOT NULL,
      priority TINYINT UNSIGNED NOT NULL DEFAULT 50,
      summary VARCHAR(500) NULL,
      handling VARCHAR(30) NOT NULL DEFAULT 'queued',
      status VARCHAR(24) NOT NULL DEFAULT 'pending',
      workflow_job_id BIGINT UNSIGNED NULL,
      result TEXT NULL,
      attempts INT UNSIGNED NOT NULL DEFAULT 0,
      available_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      processed_at DATETIME NULL,
      UNIQUE KEY uq_supervision_source_event(source_event_id),
      INDEX idx_supervision_pending(status,handling,priority,available_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await db().execute(`CREATE TABLE IF NOT EXISTS agent_supervision_state (
      id TINYINT PRIMARY KEY,
      locked_until DATETIME NULL,
      last_work_ai_at DATETIME NULL,
      last_supervisor_ai_at DATETIME NULL,
      work_ai_day DATE NULL,
      work_ai_count INT UNSIGNED NOT NULL DEFAULT 0,
      supervisor_ai_day DATE NULL,
      supervisor_ai_count INT UNSIGNED NOT NULL DEFAULT 0,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await db().execute('INSERT IGNORE INTO agent_supervision_state(id) VALUES(1)');
  })().catch(e => { ready = null; throw e; });
  return ready;
}

async function commandRecord(commandId: number, action: string, status: string, notes: string, actor: string) {
  await db().execute('INSERT INTO agent_command_history(command_id,action,status,notes,actor) VALUES(?,?,?,?,?)',
    [commandId, action, status, notes.slice(0, 2000), actor.slice(0, 191)]).catch(() => null);
}

/** Called after a significant AI event is committed. Routine replies return without DB/AI work. */
export async function observeAgentEvent(input: {
  eventId: number; conversationId?: number | null; eventType: string; status: string; details?: unknown;
}) {
  const signal = classifyAgentEvent(input.eventType, input.status, input.details);
  if (!signal) return null;
  await ensureAutomaticSupervisionSchema();
  const conversationId = Number(input.conversationId || 0) || null;
  if (conversationId && signal.issue !== 'reply_quality_review') {
    const recent = await one<any>(`SELECT id,status FROM agent_supervision_queue
      WHERE conversation_id=? AND issue_type=? AND created_at>=NOW()-INTERVAL 1 HOUR
      ORDER BY id DESC LIMIT 1`, [conversationId, signal.issue]);
    if (recent) return { duplicate: true, queueId: Number(recent.id), signal };
  }
  const customerId = conversationId
    ? Number((await one<any>('SELECT customer_id FROM conversations WHERE id=? LIMIT 1', [conversationId]))?.customer_id || 0) || null
    : null;
  const detailsText = typeof input.details === 'string' ? input.details : JSON.stringify(input.details || {});
  const [inserted]: any = await db().execute(`INSERT IGNORE INTO agent_supervision_queue
    (source_event_id,conversation_id,customer_id,event_type,event_status,details,issue_type,severity,priority,summary,handling,status)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, [
    input.eventId, conversationId, customerId, input.eventType, input.status, detailsText.slice(0, 12000),
    signal.issue, signal.severity, signal.priority, signal.summary,
    signal.immediateCorrection ? 'deterministic' : 'queued', signal.immediateCorrection ? 'processing' : 'pending',
  ]);
  const queueId = Number(inserted.insertId || 0);
  if (!queueId) return { duplicate: true, signal };

  if (signal.immediateCorrection) {
    const correction = customerCorrectionForSignal(signal, {
      event_id: input.eventId, conversation_id: conversationId || undefined, customer_id: customerId || undefined, details: input.details,
    });
    if (correction && customerId) {
      const commandId = await createGuidance(
        'work', 'sales', correction.body,
        `Automatic event #${input.eventId}: ${signal.summary}${detailsText ? ` Evidence: ${detailsText.slice(0, 500)}` : ''}`,
        `automatic-work-event-${input.eventId}`, true, {
          commandKey: `automatic-event:${input.eventId}:${signal.issue}`,
          scopeType: 'customer', customerId, conversationId,
          reason: correction.reason, priority: signal.priority,
          expiresAt: new Date(Date.now() + correction.expiresHours * 3600000),
          completionCondition: correction.completion, executionMode: 'guidance', persistent: false,
          kind: 'automatic_customer_correction',
        },
      );
      await db().execute("UPDATE agent_supervision_queue SET status='processed',result=?,processed_at=NOW() WHERE id=?",
        [`Created immediate customer-specific Work command #${commandId}.`, queueId]);
      await commandRecord(commandId, 'created_by_automatic_work', 'active', signal.summary, 'automatic-work');
      return { queueId, commandId, signal };
    }
    await db().execute("UPDATE agent_supervision_queue SET handling='ai_review',status='pending' WHERE id=?", [queueId]);
  }
  return { queueId, signal };
}

async function claimSupervisionLock() {
  await ensureAutomaticSupervisionSchema();
  const [claimed]: any = await db().execute(`UPDATE agent_supervision_state
    SET locked_until=DATE_ADD(NOW(),INTERVAL 3 MINUTE)
    WHERE id=1 AND (locked_until IS NULL OR locked_until<NOW())`);
  return Number(claimed.affectedRows || 0) === 1;
}

function dailyCap(name: string, fallback: number) {
  const value = Math.floor(Number(process.env[name] || fallback));
  return Number.isFinite(value) && value >= 0 ? Math.min(100, value) : fallback;
}

async function workAiBudget(state: any, cooldownMinutes: number, capOverride?: number) {
  const cap = capOverride == null ? dailyCap('AGENT_AUTO_WORK_DAILY_CAP', 12) : Math.max(0, Math.min(500, Math.floor(capOverride)));
  const last = state?.last_work_ai_at ? new Date(state.last_work_ai_at).getTime() : 0;
  const day = new Date().toISOString().slice(0, 10);
  const used = String(state?.work_ai_day || '').slice(0, 10) === day ? Number(state?.work_ai_count || 0) : 0;
  return used < cap && (!last || Date.now() - last >= cooldownMinutes * 60_000);
}

async function supervisorAiBudget(state: any, cooldownMinutes: number, capOverride?: number) {
  const cap = capOverride == null ? dailyCap('AGENT_AUTO_SUPERVISOR_DAILY_CAP', 6) : Math.max(0, Math.min(300, Math.floor(capOverride)));
  const last = state?.last_supervisor_ai_at ? new Date(state.last_supervisor_ai_at).getTime() : 0;
  const day = new Date().toISOString().slice(0, 10);
  const used = String(state?.supervisor_ai_day || '').slice(0, 10) === day ? Number(state?.supervisor_ai_count || 0) : 0;
  return used < cap && (!last || Date.now() - last >= cooldownMinutes * 60_000);
}

async function markWorkAiUsed() {
  await db().execute(`UPDATE agent_supervision_state SET last_work_ai_at=NOW(),
    work_ai_count=IF(work_ai_day=CURDATE(),work_ai_count+1,1),work_ai_day=CURDATE() WHERE id=1`);
}
async function markSupervisorAiUsed() {
  await db().execute(`UPDATE agent_supervision_state SET last_supervisor_ai_at=NOW(),
    supervisor_ai_count=IF(supervisor_ai_day=CURDATE(),supervisor_ai_count+1,1),supervisor_ai_day=CURDATE() WHERE id=1`);
}

/** Execute Supervisor/Human commands addressed to Work as real tasks, not passive text. */
export async function executePendingWorkCommands(actor = 'automatic-work-executor') {
  await ensureAutomaticSupervisionSchema();
  if (!await enabled('work')) return { skipped: 'Work Agent disabled' };
  await db().execute(`UPDATE agent_control_guidance SET status='active',execution_result='Previous Work execution was interrupted; safely retried.'
    WHERE target='work' AND status='applied' AND execution_mode='task' AND applied_at<NOW()-INTERVAL 10 MINUTE`).catch(()=>null);
  const budgetState = await one<any>('SELECT * FROM agent_supervision_state WHERE id=1');
  if (!await workAiBudget(budgetState, 0)) return { skipped: 'Work AI daily budget reached' };
  const commands = await rows<any>(`SELECT * FROM agent_control_guidance
    WHERE target='work' AND status='active' AND execution_mode='task' AND source IN ('supervisor','owner')
      AND (expires_at IS NULL OR expires_at>NOW())
    ORDER BY CASE authority_level WHEN 'human_administrator' THEN 0 ELSE 1 END,priority DESC,id DESC LIMIT 1`).catch(() => []);
  const results: any[] = [];
  for (const command of commands) {
    const [claim]: any = await db().execute(`UPDATE agent_control_guidance SET status='applied',applied_at=NOW(),applied_count=applied_count+1,
      execution_result='Work Agent execution started.' WHERE id=? AND status='active'`, [Number(command.id)]);
    if (!claim.affectedRows) continue;
    await markWorkAiUsed();
    await commandRecord(Number(command.id), 'applied', 'applied', 'Work Agent claimed the task for execution.', actor);
    try {
      let resultText = '';
      if (command.customer_id) {
        const { analyzeWorkCustomer, workCustomerDetail } = await import('./agent-control');
        await analyzeWorkCustomer(Number(command.customer_id), actor);
        const detail = await workCustomerDetail(Number(command.customer_id));
        resultText = String(detail?.controls?.ai_plan || '').slice(0, 3000) || 'Customer-scoped Work plan generated.';
      } else {
        const { runAgent } = await import('./agent-control');
        const runId = await runAgent('work', `${command.body}\nCompletion condition: ${command.completion_condition || 'record a verified result'}`, actor);
        const run = await one<any>('SELECT report FROM agent_control_runs WHERE id=? LIMIT 1', [runId]);
        resultText = String(run?.report || `Work run #${runId} completed.`).slice(0, 5000);
      }
      await db().execute(`UPDATE agent_control_guidance SET status='completed',execution_result=?,verification_result=?,
        verified_at=NOW(),verified_by=? WHERE id=?`, [resultText, 'Work Agent completed the commanded task and recorded its report.', actor, Number(command.id)]);
      await commandRecord(Number(command.id), 'completed', 'completed', resultText, actor);
      results.push({ id: Number(command.id), status: 'completed', result: resultText.slice(0, 500) });
    } catch (e: any) {
      const error = String(e?.message || e).slice(0, 1000);
      await db().execute("UPDATE agent_control_guidance SET status='failed',execution_result=? WHERE id=?", [error, Number(command.id)]);
      await commandRecord(Number(command.id), 'failed', 'failed', error, actor);
      await createWorkflowJob({
        customer_id: command.customer_id ? Number(command.customer_id) : null,
        title: `Supervisor review: Work command #${command.id} failed`,
        question: `Work command #${command.id} failed to execute. Inspect the evidence and decide whether to retry safely or send to Human. Error: ${error}`,
        source_agent: 'work', status: 'supervisor_review', priority: 90,
        work_report: `Command #${command.id} execution failed: ${error}`, created_by: actor,
      });
      setTimeout(()=>{void processAutomaticSupervision({workLimit:0,supervisorLimit:1}).catch(()=>null)},25);
      results.push({ id: Number(command.id), status: 'failed', error });
    }
  }
  return { processed: results.length, results };
}

async function processQueuedWorkSignals(state: any, limit: number, cooldownMinutes = 5, capOverride?: number) {
  await db().execute(`UPDATE agent_supervision_queue SET status='pending',available_at=NOW()
    WHERE status='processing' AND processed_at IS NULL AND created_at<NOW()-INTERVAL 10 MINUTE`).catch(()=>null);
  const events = await rows<any>(`SELECT * FROM agent_supervision_queue
    WHERE status='pending' AND handling IN ('queued','ai_review') AND available_at<=NOW()
      AND attempts<3 ORDER BY priority DESC,id ASC LIMIT ${Math.max(1, Math.min(5, limit))}`);
  const results: any[] = [];
  for (const event of events) {
    if (!await workAiBudget(state, cooldownMinutes, capOverride)) break;
    await db().execute('UPDATE agent_supervision_queue SET status=?,attempts=attempts+1 WHERE id=?', ['processing', Number(event.id)]);
    try {
      const jobId = await createWorkflowJob({
        customer_id: event.customer_id ? Number(event.customer_id) : null,
        conversation_id: event.conversation_id ? Number(event.conversation_id) : null,
        title: `Automatic Work supervision: ${String(event.issue_type).replaceAll('_', ' ')}`,
        question: `${event.summary}\nEvent: ${event.event_type} (${event.event_status || 'recorded'}). Evidence: ${String(event.details || '').slice(0, 1500)}`,
        source_agent: 'work', status: 'work_review', priority: Number(event.priority || 70), created_by: 'automatic-supervisor',
      });
      const work = await runWorkAgent({ jobId, actor: 'automatic-supervisor' });
      await markWorkAiUsed();
      state.last_work_ai_at = new Date();
      await db().execute(`UPDATE agent_supervision_queue SET status='processed',workflow_job_id=?,result=?,processed_at=NOW() WHERE id=?`,
        [jobId, JSON.stringify(work).slice(0, 3000), Number(event.id)]);
      results.push({ event: Number(event.id), jobId, work });
    } catch (e: any) {
      await db().execute("UPDATE agent_supervision_queue SET status='failed',result=?,processed_at=NOW() WHERE id=?",
        [String(e?.message || e).slice(0, 1000), Number(event.id)]);
      results.push({ event: Number(event.id), error: String(e?.message || e) });
    }
  }
  return results;
}

async function processSupervisorEscalations(state: any, limit: number, cooldownMinutes = 10, capOverride?: number) {
  const jobs = await rows<any>(`SELECT * FROM agent_workflow_jobs
    WHERE status='supervisor_review' AND created_at>=NOW()-INTERVAL 3 DAY
    ORDER BY priority DESC,id ASC LIMIT ${Math.max(1, Math.min(4, limit))}`);
  const results: any[] = [];
  for (const job of jobs) {
    if (!await supervisorAiBudget(state, cooldownMinutes, capOverride)) break;
    try {
      const result = await runSupervisorAgent({ jobId: Number(job.id), actor: 'automatic-supervisor' });
      await markSupervisorAiUsed();
      state.last_supervisor_ai_at = new Date();
      results.push({ job: Number(job.id), result });
    } catch (e: any) {
      results.push({ job: Number(job.id), error: String(e?.message || e) });
    }
  }
  return results;
}

/** Main automatic worker. Safe to call repeatedly; lock, cooldown, daily caps and unique keys prevent loops. */
export async function processAutomaticSupervision(opts: { workLimit?: number; supervisorLimit?: number } = {}) {
  await ensureAutomaticSupervisionSchema();
  if (await isAutomationPaused()) return { skipped: 'AI automation paused' };
  if (!await claimSupervisionLock()) return { skipped: 'Already running' };
  try {
    const commands = await executePendingWorkCommands().catch(e => ({ error: String(e?.message || e) }));
    const state = await one<any>('SELECT * FROM agent_supervision_state WHERE id=1');
    const policy = await import('./agent-control').then(m => m.workPolicy()).catch(() => null);
    const limits = {
      workCooldownMinutes: Number(policy?.work_cooldown_minutes ?? 5),
      workDailyCap: Number(policy?.work_daily_cap ?? dailyCap('AGENT_AUTO_WORK_DAILY_CAP', 12)),
      supervisorCooldownMinutes: Number(policy?.supervisor_cooldown_minutes ?? 10),
      supervisorDailyCap: Number(policy?.supervisor_daily_cap ?? dailyCap('AGENT_AUTO_SUPERVISOR_DAILY_CAP', 6)),
    };
    const workLimit = Math.max(0, Math.min(4, Number(opts.workLimit ?? 1)));
    const supervisorLimit = Math.max(0, Math.min(3, Number(opts.supervisorLimit ?? 1)));
    const work = workLimit ? await processQueuedWorkSignals(state, workLimit, limits.workCooldownMinutes, limits.workDailyCap) : [];
    const supervisor = supervisorLimit ? await processSupervisorEscalations(state, supervisorLimit, limits.supervisorCooldownMinutes, limits.supervisorDailyCap) : [];
    return { ok: true, commands, work, supervisor, limits };
  } finally {
    await db().execute('UPDATE agent_supervision_state SET locked_until=NULL WHERE id=1').catch(() => null);
  }
}

export async function automaticSupervisionStatus() {
  await ensureAutomaticSupervisionSchema();
  const [state, queue] = await Promise.all([
    one<any>('SELECT locked_until,last_work_ai_at,last_supervisor_ai_at,work_ai_day,work_ai_count,supervisor_ai_day,supervisor_ai_count FROM agent_supervision_state WHERE id=1'),
    rows<any>(`SELECT status,COUNT(*) n FROM agent_supervision_queue GROUP BY status`).catch(() => []),
  ]);
  const policy = await import('./agent-control').then(m => m.workPolicy()).catch(() => null);
  return {
    state, pending: Object.fromEntries(queue.map((r: any) => [String(r.status), Number(r.n)])),
    workDailyCap: Number(policy?.work_daily_cap ?? dailyCap('AGENT_AUTO_WORK_DAILY_CAP', 12)),
    supervisorDailyCap: Number(policy?.supervisor_daily_cap ?? dailyCap('AGENT_AUTO_SUPERVISOR_DAILY_CAP', 6)),
    workCooldownMinutes: Number(policy?.work_cooldown_minutes ?? 5),
    supervisorCooldownMinutes: Number(policy?.supervisor_cooldown_minutes ?? 10),
  };
}
