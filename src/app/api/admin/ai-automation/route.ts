import { adminDenied } from '../../../../lib/admin-guard';
import { getAdminSession } from '../../../../lib/admin';
import { db, one, rows } from '../../../../lib/db';
import { telegramDashboard } from '../../../../lib/telegram-automation';
import { groupReaderDashboard, listSupplierSources, listGroupSources } from '../../../../lib/group-reader';
import { facebookPublishPreflight } from '../../../../lib/facebook';
import { automaticSupervisionStatus } from '../../../../lib/automatic-supervision';
import { workPolicy } from '../../../../lib/agent-control';
import { listGroupImports } from '../../../../lib/group-import';
import { whatsappConfigSummary } from '../../../../lib/meta';
import { isAutomationPaused, setAutomationPaused } from '../../../../lib/automation-pause';

export const dynamic = 'force-dynamic';

function parse(value: any) { if (!value) return {}; if (typeof value === 'object') return value; try { return JSON.parse(value); } catch { return {}; } }
function num(v: any) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
export async function GET() {
  const d = await adminDenied(); if (d) return d;
  try {
    const [tg, gr, sup, imports, pause, sup2, policy] = await Promise.all([
      telegramDashboard().catch(() => null),
      groupReaderDashboard().catch(() => null),
      facebookPublishPreflight().catch(() => null),
      listGroupImports().catch(() => []),
      isAutomationPaused(),
      automaticSupervisionStatus().catch(() => null),
      workPolicy().catch(() => null),
    ]);
    const stats: any = await one(`SELECT COUNT(*) total,
        SUM(DATE(created_at)=CURDATE()) imported_today,
        SUM(review_status='pending') pending,
        SUM(review_status='approved') approved,
        SUM(review_status='rejected') rejected,
        SUM(match_status IN ('confirmed','possible')) duplicate_signals
      FROM inventory_import_items WHERE source IN ('telegram','whatsapp_group')`).catch(() => null);
    const failed: any = await one("SELECT COUNT(*) n FROM social_publish_log WHERE channel='facebook' AND status='failed'").catch(() => null);
    const lastTg: any = await one("SELECT MAX(created_at) at FROM telegram_automation_events WHERE status IN ('ok','completed','review')").catch(() => null);
    const fbLogs: any[] = await rows<any>("SELECT l.id,l.vehicle_id,l.status,l.external_id,l.details,l.created_at FROM social_publish_log l WHERE l.channel='facebook' ORDER BY l.id DESC LIMIT 400").catch(() => []);
    const fbByVehicle = new Map<number, any>();
    for (const row of fbLogs) { const vid = Number(row.vehicle_id || 0); if (vid && !fbByVehicle.has(vid)) fbByVehicle.set(vid, row); }
    const queue = (imports || []).slice(0, 120).map((i: any) => {
      const raw = parse(i.raw_payload); const p = parse(i.proposed_vehicle); const ev = parse(i.evidence_json);
      const media = Array.isArray(i.media_items) ? i.media_items : [];
      const vid = Number(i.approved_vehicle_id || i.vehicle_id || i.matched_vehicle_id || 0) || null;
      const fb = vid ? fbByVehicle.get(vid) : null;
      return {
        id: Number(i.id), source: i.source, source_message_id: i.source_message_id, received_at: i.created_at,
        review_status: i.review_status, match_status: i.match_status, duplicate_risk: i.duplicate_risk,
        extraction_confidence: i.extraction_confidence, association_status: i.association_status,
        group: raw.groupName || i.group_external_id || null, sender: raw.senderName || raw.sender || null,
        text: String(raw.text || '').slice(0, 4000),
        brand: i.brand || p.brand || '', model: i.model || p.model || '', model_year: i.model_year || p.model_year || null,
        stock_no: i.stock_no || '', vehicle_status: i.vehicle_status || '', vehicle_id: vid,
        source_price: p.price_value ?? p.supplier_price_usd ?? p.price_usd ?? null,
        currency: p.price_currency || p.currency || null,
        advertised_price: p.price_usd ?? p.final_price_usd ?? null,
        category: p.category || null, engine: p.engine || null, fuel_type: p.fuel_type || null,
        transmission: p.transmission || null, mileage_km: p.mileage_km || null, condition: p.condition || null,
        location: p.location || p.city || null, media_count: Number(i.media_count || media.length),
        media: media.slice(0, 20).map((m: any) => ({ id: m.id, url: m.url, is_cover: Number(m.is_cover) === 1 })),
        validation: Array.isArray(ev.match?.reasons) ? ev.match.reasons.slice(0, 8) : [],
        facebook: fb ? { status: fb.status, external_id: fb.external_id, created_at: fb.created_at, details: String(fb.details || '').slice(0, 300) } : null,
        error: i.review_status === 'rejected' ? null : null,
      };
    });
    const tgConn = tg?.connection || {};
    const grHealth = gr?.health || {};
    const grBridge = (gr?.bridges || [])[0] || {};
    const bridges = gr?.bridges || [];
    const grOnline = bridges.some((b: any) => b.status === 'online' && b.last_heartbeat_at && (Date.now() - new Date(b.last_heartbeat_at).getTime()) < 180000);
    return Response.json({
      checkedAt: new Date().toISOString(), paused: pause,
      stats: {
        total: num(stats?.total), importedToday: num(stats?.imported_today), pending: num(stats?.pending),
        approved: num(stats?.approved), rejected: num(stats?.rejected), duplicateSignals: num(stats?.duplicate_signals),
        failedPublications: num(failed?.n), lastTelegramSuccess: lastTg?.at || null,
      },
      telegram: tg ? { settings: tg.settings, config: tg.config, connection: { state: tgConn.state, checked_at: tgConn.checked_at, last_error: tgConn.last_error, webhook: tgConn.details?.webhook || null, bot: tgConn.details?.bot || null, group: tgConn.details?.group || null }, last_received: tg.last_received, counts: tg.counts, photos: tg.photos, failed_jobs: tg.failed_jobs || [] } : null,
      whatsapp: {
        groups: { online: grOnline, health: grHealth, bridge: { bridge_id: grBridge.bridge_id, status: grBridge.status, last_heartbeat_at: grBridge.last_heartbeat_at, visible_groups: grBridge.visible_groups }, bridges, stats: gr?.stats || {}, runs: (gr?.runs || []).slice(0, 5) },
        supplier_sources: await listSupplierSources().catch(() => []),
        group_sources: await listGroupSources().catch(() => []),
        cloud: whatsappConfigSummary(),
      },
      facebook: sup ? { connected: sup.connected, pageName: sup.name, pageId: sup.id, publicationReady: sup.publicationReady, publicationReadiness: sup.publicationReadiness, debugAvailable: sup.debugAvailable, expiresAt: sup.expiresAt, daysLeft: sup.daysLeft, missingScopes: sup.missingScopes, warnings: sup.warnings, feedReadable: sup.feedReadable, lastError: sup.error || sup.feedError || null } : null,
      agentSupervision: sup2, policy,
      queue,
    });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || 'Could not load automation overview').slice(0, 300) }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const d = await adminDenied(); if (d) return d;
  const session = await getAdminSession().catch(() => null);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === 'pause') {
      const value = body.paused === true;
      await setAutomationPaused(value, String(session?.email || 'admin'));
      return Response.json({ ok: true, paused: value });
    }
    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (e: any) { return Response.json({ error: String(e?.message || 'Action failed').slice(0, 300) }, { status: 400 }); }
}
