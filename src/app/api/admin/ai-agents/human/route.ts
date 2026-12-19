import { getAdminSession } from '../../../../../lib/admin';
import { claimHumanTask, humanAgentDetail, humanAgentQueue, resolveHumanTask } from '../../../../../lib/agents/human-agent';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
async function allowed() {
  const session = await getAdminSession();
  return session?.role === 'owner' || session?.role === 'admin' ? session : null;
}
export async function GET(req: Request) {
  if (!await allowed()) return Response.json({ error: 'Owner or administrator access required' }, { status: 403 });
  const q = new URL(req.url).searchParams;
  try {
    if (q.get('view') === 'detail') {
      const id = Number(q.get('id'));
      if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid task');
      return Response.json(await humanAgentDetail(id), { headers: { 'Cache-Control': 'no-store' } });
    }
    return Response.json({ jobs: await humanAgentQueue(q.get('status') || 'human_required,human_review') }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || 'Could not load Human Agent queue') }, { status: 400 });
  }
}
export async function POST(req: Request) {
  const user = await allowed();
  if (!user) return Response.json({ error: 'Owner or administrator access required' }, { status: 403 });
  if (req.headers.get('sec-fetch-site') === 'cross-site') return Response.json({ error: 'Cross-origin request refused' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const id = Number(body.id);
  if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: 'Invalid task' }, { status: 400 });
  try {
    if (body.action === 'claim') return Response.json(await claimHumanTask(id, user.email));
    if (body.action === 'resolve') return Response.json(await resolveHumanTask({
      id, decision: body.decision, note: String(body.note || ''), directive: String(body.directive || ''),
      target: String(body.target || ''), actor: user.email,
    }));
    return Response.json({ error: 'Unknown Human Agent action' }, { status: 400 });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || 'Human Agent action failed').slice(0, 250) }, { status: 400 });
  }
}
