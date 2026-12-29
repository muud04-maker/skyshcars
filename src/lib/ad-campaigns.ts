import { db, one, rows } from './db';
import { sellableVehicleSql } from './exact-photos';

let ready: Promise<void> | null = null;
export function ensureAdCampaignSchema() {
  if (!ready) ready = db().execute(`CREATE TABLE IF NOT EXISTS ai_ad_campaigns(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    vehicle_id BIGINT UNSIGNED NOT NULL,
    facebook_ref VARCHAR(191) NULL,
    notes TEXT NULL,
    ai_instructions TEXT NULL,
    priority INT NOT NULL DEFAULT 0,
    starts_at DATETIME NULL,
    ends_at DATETIME NULL,
    status ENUM('active','paused','ended') NOT NULL DEFAULT 'active',
    featured BOOLEAN NOT NULL DEFAULT FALSE,
    created_by VARCHAR(191) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX(vehicle_id),INDEX(status,starts_at,ends_at),INDEX(facebook_ref)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).then(async () => {
    for (const [column, definition] of [
      ['ai_instructions', 'TEXT NULL'],
      ['priority', 'INT NOT NULL DEFAULT 0'],
      ['target_country', 'VARCHAR(80) NULL'],
    ] as Array<[string, string]>) {
      try { await db().execute(`ALTER TABLE ai_ad_campaigns ADD COLUMN ${column} ${definition}`); }
      catch (error: any) { if (error?.code !== 'ER_DUP_FIELDNAME') throw error; }
    }
  }).catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

export async function listAdCampaigns() {
  await ensureAdCampaignSchema();
  return rows<any>(`SELECT a.*,v.stock_no,v.category,v.brand,v.model,v.trim_name,v.model_year,
      v.price_usd,v.status vehicle_status,
      (SELECT COUNT(DISTINCT r.conversation_id) FROM chat_referrals r
        WHERE r.source_id=a.facebook_ref) inquiry_count,
      (SELECT MAX(r.created_at) FROM chat_referrals r
        WHERE r.source_id=a.facebook_ref) last_inquiry_at
    FROM ai_ad_campaigns a JOIN vehicles v ON v.id=a.vehicle_id
    ORDER BY a.status='active' DESC,a.priority DESC,a.featured DESC,a.updated_at DESC LIMIT 100`);
}

export async function saveAdCampaign(input: any, actor = 'admin') {
  await ensureAdCampaignSchema();
  const vehicleId = Number(input.vehicle_id);
  if (!vehicleId) throw new Error('Choose an advertised vehicle');
  const vehicle: any = await one<any>(`SELECT id,status FROM vehicles v WHERE id=? AND ${sellableVehicleSql('v')} LIMIT 1`, [vehicleId]);
  if (!vehicle) throw new Error('Only an Available vehicle can be marked as advertised');
  const status = ['active', 'paused', 'ended'].includes(String(input.status)) ? String(input.status) : 'active';
  const sqlDate = (value: any) => String(value || '').trim().replace('T', ' ').slice(0, 19) || null;
  const values = [
    vehicleId, String(input.facebook_ref || '').trim().slice(0, 191) || null,
    String(input.notes || '').trim().slice(0, 4000) || null,
    String(input.ai_instructions || '').trim().slice(0, 4000) || null,
    Math.max(-100, Math.min(100, Math.round(Number(input.priority) || 0))),
    sqlDate(input.starts_at), sqlDate(input.ends_at), String(input.target_country || '').trim().slice(0, 80) || null, status, input.featured ? 1 : 0, actor,
  ];
  const id = Number(input.id);
  if (id) {
    await db().execute(`UPDATE ai_ad_campaigns SET vehicle_id=?,facebook_ref=?,notes=?,ai_instructions=?,priority=?,starts_at=?,ends_at=?,target_country=?,
      status=?,featured=?,created_by=? WHERE id=?`, [...values, id]);
    return { ok: true, id };
  }
  const [result]: any = await db().execute(`INSERT INTO ai_ad_campaigns(
    vehicle_id,facebook_ref,notes,ai_instructions,priority,starts_at,ends_at,target_country,status,featured,created_by
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`, values);
  return { ok: true, id: Number(result.insertId) };
}

/**
 * A manual ad is often sent by an outside media buyer, so we only have the message the
 * customer saw. Let an admin paste that message, tick every vehicle it showed and make
 * the report immediately visible to Sales. No Meta ad id is required for this path.
 */
export async function saveReportedAd(input: any, actor = 'admin') {
  const text = String(input.ad_text || '').trim();
  if (text.length < 5) throw new Error('Paste the advertisement text or tell us what the customer saw');
  const ids = Array.from(new Set((Array.isArray(input.vehicle_ids) ? input.vehicle_ids : []).map((x: any) => Number(x)).filter(Boolean))).slice(0, 12);
  if (!ids.length) throw new Error('Tick at least one vehicle shown in the advertisement');
  const sourceRef = String(input.source_ref || '').trim().slice(0, 191) || null;
  const country = String(input.target_country || '').trim().slice(0, 80) || null;
  const excerpt = text.slice(0, 2500);
  let saved = 0;
  for (const id of ids) {
    await saveAdCampaign({ vehicle_id: id, facebook_ref: sourceRef,
      notes: 'External ad reported by the team on ' + new Date().toISOString().slice(0, 10) + '. Customer-facing ad: ' + excerpt,
      ai_instructions: 'CURRENT EXTERNAL ADVERTISEMENT reported by the team. Customer-facing ad text: "' + excerpt + '". Every vehicle ticked when this report was saved appears in the same ad. If a customer refers to this ad, offer only these exact vehicles and their verified current inventory price and availability. Never invent a model, price, discount or shipping cost.',
      priority: 100, status: 'active', featured: true, target_country: country }, actor);
    saved++;
  }
  return { ok: true, saved, vehicle_ids: ids };
}

export async function activeAdVehicleForSource(sourceId: unknown) {
  const ref = String(sourceId || '').trim();
  if (!ref) return null;
  await ensureAdCampaignSchema();
  // A shared multi-vehicle post may point at several campaigns. Never guess one vehicle from an ambiguous ref.
  const matches=await rows<any>(`SELECT id,vehicle_id,priority,ai_instructions,notes,facebook_ref,target_country,starts_at,ends_at FROM ai_ad_campaigns
    WHERE facebook_ref=? AND status='active'
      AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>=NOW())
    ORDER BY priority DESC,featured DESC,updated_at DESC LIMIT 2`, [ref]);
  return matches.length===1?matches[0]:null;
}

/**
 * Every active campaign row for one Facebook post/ad id.
 * Dec 22: a shared post can advertise SEVERAL vehicles (the 2026-12-22 post = 2021 Kawasaki Ninja
 * 400 + 2018 BMW X1). Those campaign rows are the exact advertised shortlist; the generic text
 * matcher must not expand it into unrelated catalogue rows.
 */
export async function activeAdVehiclesForSource(sourceId: unknown) {
  const ref = String(sourceId || '').trim();
  if (!ref) return [];
  await ensureAdCampaignSchema();
  return rows<any>(`SELECT id,vehicle_id,priority,ai_instructions,notes,facebook_ref,target_country,starts_at,ends_at FROM ai_ad_campaigns
    WHERE facebook_ref=? AND status='active'
      AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>=NOW())
    ORDER BY priority DESC,featured DESC,updated_at DESC LIMIT 12`, [ref]);
}

export async function recentActiveAdContext(limit = 6) {
  await ensureAdCampaignSchema();
  return rows<any>(`SELECT a.id,a.vehicle_id,a.facebook_ref,a.notes,a.ai_instructions,a.priority,a.starts_at,a.ends_at,a.target_country,v.stock_no,v.brand,v.model,v.model_year,v.price_usd
    FROM ai_ad_campaigns a JOIN vehicles v ON v.id=a.vehicle_id
    WHERE a.status='active' AND (a.starts_at IS NULL OR a.starts_at<=NOW()) AND (a.ends_at IS NULL OR a.ends_at>=NOW())
    ORDER BY a.priority DESC,a.featured DESC,a.updated_at DESC LIMIT ${Math.max(1, Math.min(20, Number(limit) || 6))}`);
}

export async function activeAdVehicleForText(text: string) {
  const t = String(text || '').toLowerCase(); if (!t.trim()) return null;
  const ads = await recentActiveAdContext(20).catch(() => [] as any[]);
  const hits = ads.filter((a: any) => {
    const stock = String(a.stock_no || '').toLowerCase(); const brand = String(a.brand || '').toLowerCase(); const model = String(a.model || '').toLowerCase();
    if (stock && t.includes(stock)) return true;
    const phrase = (brand + ' ' + model).trim(); if (phrase && t.includes(phrase)) return true;
    return model.length >= 4 && t.includes(model);
  });
  if (!hits.length) return null;
  let chosen: any = hits.length === 1 ? hits[0] : null;
  if (!chosen) {
    const years = [...t.matchAll(/\b(19|20)\d{2}\b/g)].map(m => Number(m[0]));
    const yh = hits.filter((a: any) => years.includes(Number(a.model_year)));
    if (yh.length === 1) chosen = yh[0];
  }
  if (!chosen) return null;
  return one<any>('SELECT v.* FROM vehicles v WHERE v.id=? LIMIT 1', [Number(chosen.vehicle_id)]).catch(() => null);
}
