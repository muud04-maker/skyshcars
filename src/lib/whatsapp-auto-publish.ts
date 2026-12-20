import { one } from './db';
import { decideTelegramAutoPublish } from './telegram-rules';
import { reviewGroupImport, publicDescription } from './group-import';
import { isGroupAllowed, isSupplierContactAllowed } from './group-reader';
import { isAutomationPaused } from './automation-pause';
import { getAutomationSettings } from './automation';

function obj(v: any) { if (v && typeof v === 'object') return v; try { return JSON.parse(String(v || '{}')); } catch { return {}; } }

/** Automatic website + Facebook publication for authorized WhatsApp group or supplier imports. */
export async function autoPublishWhatsAppImport(id: number) {
  const item: any = await one<any>(`SELECT * FROM inventory_import_items WHERE id=? AND source='whatsapp_group' LIMIT 1`, [Number(id)]);
  if (!item) return { ok: false, skipped: 'WhatsApp import not found' };
  if (item.review_status !== 'pending') return { ok: false, skipped: 'Import is not pending review' };
  if (await isAutomationPaused()) return { ok: false, skipped: 'AI automation is paused' };
  const raw = obj(item.raw_payload); const p = obj(item.proposed_vehicle);
  const gid = String(item.group_external_id || raw.groupId || ''); const gname = String(raw.groupName || 'Sky cars motorcycles');
  const isGroup = await isGroupAllowed(gname, gid).catch(() => false);
  const isSupplier = !isGroup && await isSupplierContactAllowed(gname, gid).catch(() => false);
  if (!isGroup && !isSupplier) return { ok: false, skipped: 'Source is not an authorized WhatsApp group or supplier' };
  const media: any = await one<any>(`SELECT COUNT(*) n, SUM(url LIKE '/media/%') verified FROM inventory_import_media WHERE import_item_id=?`, [Number(id)]);
  const decision = decideTelegramAutoPublish({
    association_status: item.association_status, match_status: item.match_status, duplicate_risk: item.duplicate_risk,
    review_status: item.review_status, extraction_confidence: item.extraction_confidence, extraction_quality: p.extraction_quality || null,
    price_value: p.price_value ?? p.price_usd, price_usd: p.price_usd, price_currency: p.price_currency,
    brand: p.brand, model: p.model, model_year: p.model_year, mileage_km: p.mileage_km, mileage_unit: 'km',
    category: p.category, availability: p.availability, text: raw.text || '', photo_count: Number(media?.verified || 0),
  }, 0.65);
  let effective: any = decision;
  const missingFields: string[] = Array.isArray(p.missing_fields) ? p.missing_fields.map(String) : [];
  const genIdent = /\b(?:\d+\s*(?:st|nd|rd|th)\s+)?generation\b/i.test(String(p.trim_name || '') + ' ' + String(p.description || ''));
  if (!effective.eligible && missingFields.length === 1 && missingFields[0] === 'year' && genIdent) {
    const remaining = decision.reasons.filter((r) => !/year is missing/i.test(r) && !/extraction quality is not sufficient/i.test(r));
    if (remaining.length === 0) effective = { ...decision, eligible: true, reasons: [] };
  }
  if (!effective.eligible) return { ok: false, skipped: decision.reasons.join('; ') || 'Review required', reasons: decision.reasons };
  const settings = await getAutomationSettings().catch(() => null);
  const result: any = await reviewGroupImport(Number(id), 'approve', {
    category: p.category, brand: p.brand, model: p.model, trim_name: p.trim_name, model_year: p.model_year,
    mileage_km: effective.mileage_km ?? p.mileage_km, mileage_unit: 'km', engine: p.engine, fuel_type: p.fuel_type,
    transmission: p.transmission, steering: p.steering, color: p.color, condition: p.condition,
    price_usd: effective.price_usd, description: publicDescription(p.description || raw.text || ''), ai_enabled: true,
    reviewer: isSupplier ? 'whatsapp-supplier-auto' : 'whatsapp-group-auto',
  }, { publishFacebook: settings?.facebook_auto !== false, sellNow: true, automatic: true });
  return { ok: true, status: 'auto_published', import_id: Number(id), source_kind: isSupplier ? 'supplier' : 'group', vehicleId: result.vehicleId, automation: result.automation || null, result };
}
