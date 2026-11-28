import { clientIp, rateLimit, tooMany } from '../../../../lib/ratelimit';
import { trackVisitor } from '../../../../lib/visitor-analytics';
import { dbConfigured } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!dbConfigured()) return new Response(null, { status: 204 });
  const limited = rateLimit(`visitor-track:${clientIp(request)}`, 180, 60_000);
  if (!limited.ok) return tooMany(limited.retryAfter);
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ ok: false }, { status: 400 });
  try {
    return Response.json(await trackVisitor(request, body), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error: any) {
    console.error('VISITOR_TRACK', error?.message || error);
    return Response.json({ ok: false }, { status: 400 });
  }
}
