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
    const url = GRAPH + '/' + page + (suffix.startsWith('?') ? suffix : suffix);
    const r = await fetch(url + (suffix.startsWith('?') ? '&' : '?') + 'access_token=' + encodeURIComponent(token));
    const j = await r.json().catch(() => null);
    return Response.json({ status: r.status, what, data: j }, { status: 200 });
  } catch (e: any) { return Response.json({ error: String(e?.message || e) }, { status: 400 }); }
}
