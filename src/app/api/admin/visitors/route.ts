import { NextResponse } from 'next/server';
import { adminDenied } from '../../../../lib/admin-guard';
import { visitorOverview } from '../../../../lib/visitor-analytics';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = await adminDenied();
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  try {
    return NextResponse.json(
      await visitorOverview({
        days: Number(params.get('days')),
        country: params.get('country') || '',
        intent: params.get('intent') || '',
        q: params.get('q') || '',
        page: Number(params.get('page')),
        limit: Number(params.get('limit')),
      }),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: any) {
    console.error('VISITOR_OVERVIEW', error?.message || error);
    return NextResponse.json({ error: 'Could not load website visitors' }, { status: 500 });
  }
}
