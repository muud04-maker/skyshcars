/*
  Daily homepage highlights selected by an administrator in the Work Agent workspace.
  The rotation is deterministic and database-backed, so no paid AI call or external cron is needed.
*/
import { db, one, rows } from './db';
import { exactPhotoSql } from './exact-photos';

let ready: Promise<void> | null = null;

export function ensureHomepageHighlightsSchema() {
  if (!ready) ready = (async () => {
    await db().execute(`CREATE TABLE IF NOT EXISTS homepage_daily_highlights (
      vehicle_id BIGINT UNSIGNED PRIMARY KEY,
      selected_by VARCHAR(191) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_highlight_created(created_at,vehicle_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e => { ready = null; throw e; });
  return ready;
}

const ELIGIBLE = `v.status='available' AND v.price_usd>0
  AND v.category IN ('car','motorcycle','machinery')
  AND EXISTS(SELECT 1 FROM vehicle_media m WHERE m.vehicle_id=v.id AND ${exactPhotoSql('m')})`;

/** Pure date rotation: each selected eligible unit gets a turn without writing a new row every day. */
export function rotateDailyHighlights(values: unknown[], now = Date.now(), limit = 3) {
  const ids = [...new Set(values.map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
  const count = Math.max(1, Math.min(6, Math.floor(Number(limit) || 3)));
  if (!ids.length) return [] as number[];
  const offset = Math.abs(Math.floor(now / 86400000)) % ids.length;
  return Array.from({ length: Math.min(count, ids.length) }, (_, i) => ids[(offset + i) % ids.length]);
}

export async function homepageDailyHighlightIds(limit = 3, now = Date.now()) {
  await ensureHomepageHighlightsSchema();
  const list = await rows<any>(`SELECT h.vehicle_id
    FROM homepage_daily_highlights h JOIN vehicles v ON v.id=h.vehicle_id
    WHERE ${ELIGIBLE}
    ORDER BY h.created_at ASC,h.vehicle_id ASC LIMIT 200`).catch(() => []);
  return rotateDailyHighlights(list.map(r => r.vehicle_id), now, limit);
}

export async function homepageHighlightCandidates(q = '', page = 1, limit = 20, category = '') {
  await ensureHomepageHighlightsSchema();
  const term = String(q || '').trim().slice(0, 120);
  const pageNumber = Math.max(1, Math.min(10000, Math.floor(Number(page) || 1)));
  const take = Math.max(5, Math.min(50, Math.floor(Number(limit) || 20)));
  const where = [ELIGIBLE];
  const args: any[] = [];
  if (term) {
    const like = `%${term}%`;
    where.push(`(v.stock_no LIKE ? OR v.brand LIKE ? OR v.model LIKE ? OR COALESCE(v.trim_name,'') LIKE ? OR CAST(v.model_year AS CHAR) LIKE ?)`);
    args.push(like, like, like, like, like);
  }
  if (['car', 'motorcycle', 'machinery'].includes(String(category))) {
    where.push('v.category=?');
    args.push(String(category));
  }
  const from = `FROM vehicles v WHERE ${where.join(' AND ')}`;
  const [list, count, selectedCount] = await Promise.all([
    rows<any>(`SELECT v.id,v.stock_no,v.category,v.brand,v.model,v.trim_name,v.model_year,v.price_usd,
        EXISTS(SELECT 1 FROM homepage_daily_highlights h WHERE h.vehicle_id=v.id) highlighted,
        (SELECT CASE WHEN m.url LIKE 'http%' THEN CONCAT('/api/photo/',m.id) ELSE m.url END
          FROM vehicle_media m WHERE m.vehicle_id=v.id AND ${exactPhotoSql('m')}
          ORDER BY m.is_cover DESC,m.sort_order,m.id LIMIT 1) cover_url
      ${from}
      ORDER BY highlighted DESC,FIELD(v.category,'car','motorcycle','machinery'),v.created_at DESC,v.id DESC
      LIMIT ${take} OFFSET ${(pageNumber - 1) * take}`, args),
    one<any>(`SELECT COUNT(*) n ${from}`, args),
    one<any>(`SELECT COUNT(*) n FROM homepage_daily_highlights h JOIN vehicles v ON v.id=h.vehicle_id WHERE ${ELIGIBLE}`).catch(() => null),
  ]);
  return {
    list: list.map(r => ({ ...r, id: Number(r.id), highlighted: Boolean(Number(r.highlighted)), price_usd: Number(r.price_usd) })),
    total: Number(count?.n || 0),
    selectedCount: Number(selectedCount?.n || 0),
    page: pageNumber,
    limit: take,
  };
}

export async function setHomepageHighlight(vehicleId: number, selected: boolean, actor: string) {
  await ensureHomepageHighlightsSchema();
  const id = Number(vehicleId);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid vehicle');
  if (selected) {
    const eligible = await one<any>(`SELECT v.id FROM vehicles v WHERE v.id=? AND ${ELIGIBLE} LIMIT 1`, [id]);
    if (!eligible) throw new Error('Only Available vehicles with a USD price and an approved exact photo can be highlighted');
    await db().execute('INSERT IGNORE INTO homepage_daily_highlights(vehicle_id,selected_by) VALUES(?,?)', [id, String(actor).slice(0, 191)]);
  } else {
    await db().execute('DELETE FROM homepage_daily_highlights WHERE vehicle_id=?', [id]);
  }
  await db().execute('INSERT INTO agent_control_audit(actor,action,entity) VALUES(?,?,?)', [
    String(actor).slice(0, 191), selected ? 'homepage_highlight_add' : 'homepage_highlight_remove', String(id),
  ]).catch(() => null);
  return { ok: true, id, selected };
}
