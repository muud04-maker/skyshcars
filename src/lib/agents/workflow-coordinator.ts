/*
  Coordinates the independent workers without merging their logic:
  Sales presents -> Work reviews/executes/escalates -> Supervisor audits/executes/human handoff.
  Each worker remains callable through its own module and API command.
*/
import { runSalesAgent } from './sales-agent';
import { runWorkAgent } from './work-agent';
import { runSupervisorAgent } from './supervisor-agent';
import { updateWorkflowJob, workflowEvent, workflowJob } from '../agent-workflow';

export async function runIndependentAgentWorkflow(input: { question?: string; customerId?: number; actor: string }) {
  const sales = await runSalesAgent(input);
  const work = await runWorkAgent({ jobId: sales.jobId, actor: input.actor });
  let supervisor: any = null;
  let finalJob = await workflowJob(sales.jobId);
  if (work.status === 'supervisor_review') {
    supervisor = await runSupervisorAgent({ jobId: sales.jobId, actor: input.actor }).catch(async e => {
      const report = `Supervisor could not complete the escalation: ${String(e?.message || e).slice(0, 300)}`;
      await updateWorkflowJob(sales.jobId, {
        status: 'human_required', supervisor_decision: 'human_required',
        supervisor_report: report,
      });
      await workflowEvent(sales.jobId, 'supervisor', 'human_handoff', 'human_required', report, input.actor);
      return { decision: 'human_required', status: 'human_required', executed: false, report };
    });
    finalJob = await workflowJob(sales.jobId);
  }
  return {
    jobId: sales.jobId, status: finalJob?.status || work.status,
    sales: { jobId: sales.jobId, status: sales.status, safetyIssue: sales.safetyIssue },
    work,
    supervisor,
    humanRequired: finalJob?.status === 'human_required',
    executed: !!work.executed || !!supervisor?.executed,
  };
}
