import { NextResponse } from 'next/server';
import { adminDenied } from '../../../../lib/admin-guard';
import { getAdminSession } from '../../../../lib/admin';
import {
  verifiedContactDashboard, listVerifiedContactCandidates, saveVerifiedContact,
  markConversationAsVerified, setVerifiedContactActive, revokeVerifiedContactAuthorization,
  deleteVerifiedContact, processDueVerifiedContactBatches, retryVerifiedContactBatch,
  retryVerifiedContactFacebook,
} from '../../../../lib/verified-contacts';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const denied = await adminDenied(); if (denied) return denied;
  try {
    const q = new URL(req.url).searchParams.get('q') || '';
    const [contacts, candidates] = await Promise.all([verifiedContactDashboard(), listVerifiedContactCandidates(q)]);
    return NextResponse.json({ contacts, candidates });
  } catch (e:any) {
    console.error('VERIFIED_CONTACTS_GET', e);
    return NextResponse.json({ error: e?.message || 'Could not load Verified Contacts' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await adminDenied(); if (denied) return denied;
  const body:any = await req.json().catch(() => ({}));
  const session:any = await getAdminSession().catch(() => null);
  const actor = String(session?.email || 'admin').slice(0, 191);
  try {
    switch (String(body?.action || '')) {
      case 'save_contact': return NextResponse.json(await saveVerifiedContact(body, actor));
      case 'mark_from_conversation': return NextResponse.json(await markConversationAsVerified(body.conversation_id, actor));
      case 'set_active': {
        return NextResponse.json(await setVerifiedContactActive(Number(body.id), !!body.active, actor));
      }
      case 'revoke': return NextResponse.json(await revokeVerifiedContactAuthorization(Number(body.id), actor));
      case 'remove': return NextResponse.json(await deleteVerifiedContact(Number(body.id)));
      case 'retry_job': {
        const out = await retryVerifiedContactBatch(Number(body.batch_id));
        const processed = await processDueVerifiedContactBatches(2).catch((e:any) => [{ error: String(e?.message || e) }]);
        return NextResponse.json({ ...out, processed });
      }
      case 'process_now': return NextResponse.json({ ok: true, processed: await processDueVerifiedContactBatches(Number(body.limit) || 5) });
      case 'retry_facebook': return NextResponse.json({ ok: true, result: await retryVerifiedContactFacebook(Number(body.import_item_id)) });
      default: return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
    }
  } catch (e:any) {
    console.error('VERIFIED_CONTACTS_POST', e);
    return NextResponse.json({ error: String(e?.message || e) }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const denied = await adminDenied(); if (denied) return denied;
  const body:any = await req.json().catch(() => ({}));
  try { return NextResponse.json(await deleteVerifiedContact(Number(body.id))); }
  catch (e:any) { return NextResponse.json({ error: String(e?.message || e) }, { status: 400 }); }
}
