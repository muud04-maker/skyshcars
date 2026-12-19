import { getAdminSession } from '../../../../../lib/admin';
import { runSalesAgent } from '../../../../../lib/agents/sales-agent';
import { workflowJobs } from '../../../../../lib/agent-workflow';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
async function allowed() {
  const session = await getAdminSession();
  return session?.role === 'owner' || session?.role === 'admin' ? session : null;
}
export async function GET() {
  if (!await allowed()) return Response.json({ error: 'Owner or administrator access required' }, { status: 403 });
  return Response.json({ jobs: await workflowJobs({ status: 'work_review,completed,rejected', limit: 50 }) }, { headers: { 'Cache-Control': 'no-store' } });
}
export async function POST(req: Request) {
  const user = await allowed();
  if (!user) return Response.json({ error: 'Owner or administrator access required' }, { status: 403 });
  if (req.headers.get('sec-fetch-site') === 'cross-site') return Response.json({ error: 'Cross-origin request refused' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  try {
    const customerId = Number(body.customer_id || 0);
    return Response.json({ ok: true, ...await runSalesAgent({
      question: String(body.question || ''), customerId: Number.isSafeInteger(customerId) && customerId > 0 ? customerId : undefined,
      actor: user.email,
    }) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || 'Sales Agent command failed').slice(0, 250) }, { status: 400 });
  }
}
