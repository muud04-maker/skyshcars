import { clientIp, rateLimit, tooMany } from '../../../../lib/ratelimit';
import { websiteChatHistory, websiteChatInbound, websiteChatReply, validChatToken } from '../../../../lib/website-chat';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token') || '';
  if (!validChatToken(token)) return Response.json({ error: 'Invalid chat session' }, { status: 400 });
  const limited = rateLimit(`website-chat-read:${clientIp(req)}`, 120, 60_000);
  if (!limited.ok) return tooMany(limited.retryAfter);
  try {
    return Response.json(await websiteChatHistory(token, 100), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Could not load this conversation' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (req.headers.get('sec-fetch-site') === 'cross-site' || (origin && (() => {
    try { return new URL(origin).host !== new URL(req.url).host; } catch { return true; }
  })())) return Response.json({ error: 'Cross-origin request refused' }, { status: 403 });
  const limited = rateLimit(`website-chat-write:${clientIp(req)}`, 30, 15 * 60_000);
  if (!limited.ok) return tooMany(limited.retryAfter);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return Response.json({ error: 'Invalid message' }, { status: 400 });
  try {
    const inbound = await websiteChatInbound(req, body);
    const reply = await websiteChatReply(inbound.conversationId);
    const history = await websiteChatHistory(String(body.token || ''), 100);
    return Response.json({
      ok: true, conversationId: inbound.conversationId, customerId: inbound.customerId,
      country: inbound.country, messages: history.messages,
      ai: reply?.status === 'sent' ? 'replied' : reply?.reason || reply?.status || 'saved',
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || 'Could not send message').slice(0, 200) }, { status: 400 });
  }
}
