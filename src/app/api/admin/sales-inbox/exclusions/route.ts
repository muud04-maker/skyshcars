import { adminDenied } from '../../../../../lib/admin-guard';
import { getAdminSession } from '../../../../../lib/admin';
import { listFollowupExclusions, excludeFollowup, restoreFollowup } from '../../../../../lib/sales-inbox';
export const dynamic = 'force-dynamic';
export async function GET() { const d = await adminDenied(); if (d) return d; return Response.json({ exclusions: await listFollowupExclusions(true) }); }
export async function POST(req: Request) {
  const d = await adminDenied(); if (d) return d;
  const b = await req.json().catch(() => ({})); const cid = Number(b.conversation_id || 0); if (!cid) return Response.json({ error: 'conversation_id required' }, { status: 400 });
  try {
    if (b.action === 'restore') return Response.json(await restoreFollowup(cid));
    const session = await getAdminSession();
    return Response.json(await excludeFollowup(cid, String(session?.email || 'admin'), String(b.reason || '')));
  } catch (e: any) { return Response.json({ error: String(e?.message || 'Follow-up exclusion failed') }, { status: 400 }); }
}
