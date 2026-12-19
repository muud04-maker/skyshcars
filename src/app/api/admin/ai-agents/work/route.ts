import { getAdminSession } from '../../../../../lib/admin';
import { runWorkAgent } from '../../../../../lib/agents/work-agent';
import { workflowJobs } from '../../../../../lib/agent-workflow';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
async function allowed() {
  const session = await getAdminSession();
  return session?.role === 'owner' || session?.role === 'admin' ? session : null;
}
export async function GET() {
  if (!await allowed()) return Response.json({ error: 'Owner or administrator access required' }, { status: 403 });
  return Response.json({
    jobs: await workflowJobs({ status: 'work_review', limit: 100 }),
    recent: await workflowJobs({ status: 'completed,rejected,supervisor_review', limit: 30 }),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
export async function POST(req: Request) {
  const user = await allowed();
  if (!user) return Response.json({ error: 'Owner or administrator access required' }, { status: 403 });
  if (req.headers.get('sec-fetch-site') === 'cross-site') return Response.json({ error: 'Cross-origin request refused' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const jobId = Number(body.job_id || 0);
  try {
    return Response.json({ ok: true, ...await runWorkAgent({
      jobId: Number.isSafeInteger(jobId) && jobId > 0 ? jobId : undefined,
      question: String(body.question || ''), actor: user.email,
    }) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || 'Work Agent command failed').slice(0, 250) }, { status: 400 });
  }
}
