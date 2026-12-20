import { getFxSnapshot, FX_CURRENCIES } from '../../../../lib/fx-rates';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const snap = await getFxSnapshot();
    return Response.json({ ...snap, currencies: FX_CURRENCIES }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    return Response.json({ error: 'Exchange rates are temporarily unavailable', detail: String(e?.message || e).slice(0, 200) }, { status: 503 });
  }
}
