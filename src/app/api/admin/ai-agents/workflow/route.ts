import { getAdminSession } from '../../../../../lib/admin';
import { runIndependentAgentWorkflow } from '../../../../../lib/agents/workflow-coordinator';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
async function allowed() {
  const session = await getAdminSession();
  return session?.role === 'owner' || session?.role === 'admin' ? session : null;
}
export async function POST(req: Request) {
  const user = await allowed();
  if (!user) return Response.json({ error: 'Owner or administrator access required' }, { status: 403 });
  if (req.headers.get('sec-fetch-site') === 'cross-site') return Response.json({ error: 'Cross-origin request refused' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const customerId = Number(body.customer_id || 0);
  try {
    const result = await runIndependentAgentWorkflow({
      question: String(body.question || 'Review current sales performance and run the full independent agent workflow.'),
      customerId: Number.isSafeInteger(customerId) && customerId > 0 ? customerId : undefined,
      actor: user.email,
    });
    return Response.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || 'Agent workflow failed').slice(0, 250) }, { status: 400 });
  }
}
