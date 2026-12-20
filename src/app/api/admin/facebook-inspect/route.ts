import { adminDenied } from '../../../../lib/admin-guard';
import { resolvePageToken, fbPageId, GRAPH } from '../../../../lib/facebook';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const d = await adminDenied(); if (d) return d;
  try {
    const token = await resolvePageToken(); const page = fbPageId();
    const what = new URL(req.url).searchParams.get('what') || 'page';
    const paths: Record<string, string> = {
      page: `?fields=id,name,call_to_action,call_to_action_type,whatsapp_number,link,website,followers_count,about`,
      posts: `/posts?limit=20&fields=id,message,created_time,permalink_url,status_type,is_published,attachments{media_type,type},call_to_action`,
      feed: `/feed?limit=20&fields=id,message,created_time,permalink_url,status_type,is_published,call_to_action`,
    };
    const suffix = paths[what] || paths.page;
    const url = GRAPH + '/' + page + suffix;
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    const j = await r.json().catch(() => null);
    return Response.json({ status: r.status, what, data: j }, { status: 200 });
  } catch (e: any) { return Response.json({ error: String(e?.message || e) }, { status: 400 }); }
}

export async function POST(req: Request) {
  const d = await adminDenied(); if (d) return d;
  try {
    const b = await req.json().catch(() => ({}));
    const token = await resolvePageToken();
    const postId = String(b.post_id || '').trim();
    if (!postId) return Response.json({ error: 'post_id required' }, { status: 400 });
    if (b.action === 'update_post') {
      const form = new URLSearchParams();
      if (typeof b.message === 'string') form.set('message', b.message);
      if (b.call_to_action !== undefined) form.set('call_to_action', JSON.stringify(b.call_to_action));
      if (b.cta_type) form.set('cta_type', String(b.cta_type));
      if (b.cta_link) form.set('cta_link', String(b.cta_link));
      const r = await fetch(GRAPH + '/' + encodeURIComponent(postId), { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
      const j = await r.json().catch(() => null);
      return Response.json({ status: r.status, result: j });
    }
    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (e: any) { return Response.json({ error: String(e?.message || e) }, { status: 400 }); }
}
