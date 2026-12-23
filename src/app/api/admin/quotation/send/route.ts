import { NextResponse } from 'next/server';
import { adminDenied } from '../../../../../lib/admin-guard';
import { maybeSendQuotationAfterReply } from '../../../../../lib/quotation-dispatch';
import { one } from '../../../../../lib/db';
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const d = await adminDenied(); if (d) return d;
  const b = await req.json().catch(() => ({}));
  const id = Number(b.conversation_id || 0), vehicleId = Number(b.vehicle_id || 0);
  if (!id || !vehicleId) return NextResponse.json({ error: 'conversation_id and vehicle_id are required' }, { status: 400 });
  const last: any = await one('SELECT MAX(id) id FROM messages WHERE conversation_id=? AND sender=\'customer\' AND direction=\'inbound\'', [id]);
  const inboundId = Number(b.inbound_id || last?.id || 0); if (!inboundId) return NextResponse.json({ error: 'no customer inbound message' }, { status: 400 });
  const out = await maybeSendQuotationAfterReply(id, inboundId, { text: '', vehicleId, needsStaff: null } as any);
  return NextResponse.json(out, { status: out.sent ? 200 : 400 });
}
