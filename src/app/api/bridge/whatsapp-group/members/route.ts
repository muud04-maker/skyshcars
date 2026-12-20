import { bridgeAuthorized } from '../../../../../lib/group-reader';
import { saveWhatsAppGroupMembers } from '../../../../../lib/group-reader';
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  if (!bridgeAuthorized(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  try { const body = await req.json().catch(() => ({})); return Response.json(await saveWhatsAppGroupMembers(body)); }
  catch (e: any) { return Response.json({ error: String(e?.message || 'Could not save group members').slice(0, 200) }, { status: 400 }); }
}
