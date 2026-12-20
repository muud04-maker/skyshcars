import { db, one } from './db';

let aliasReady: Promise<void> | null = null;
export function ensureStockAliasSchema() {
  if (!aliasReady) aliasReady = (async () => {
    await db().execute(`CREATE TABLE IF NOT EXISTS vehicle_stock_aliases(
      alias_key VARCHAR(80) PRIMARY KEY, vehicle_id INT NOT NULL, old_stock_no VARCHAR(60) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_vsa_vehicle(vehicle_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e => { aliasReady = null; throw e; });
  return aliasReady;
}

export function stockAliasKey(value: unknown) { return String(value == null ? '' : value).toUpperCase().replace(/[^A-Z0-9]/g, ''); }

export async function resolveStockAliasVehicleId(code: string): Promise<number | null> {
  const key = stockAliasKey(code); if (!key) return null;
  await ensureStockAliasSchema();
  const r = await one<any>('SELECT vehicle_id FROM vehicle_stock_aliases WHERE alias_key=? LIMIT 1', [key]);
  return r?.vehicle_id ? Number(r.vehicle_id) : null;
}

export async function stockAliasVehicleIds(codes: string[]): Promise<number[]> {
  const keys = [...new Set(codes.map(stockAliasKey).filter(Boolean))]; if (!keys.length) return [];
  await ensureStockAliasSchema();
  const ph = keys.map(() => '?').join(',');
  const rr = await db().execute(`SELECT DISTINCT vehicle_id FROM vehicle_stock_aliases WHERE alias_key IN (${ph})`, keys);
  return ((rr as any[])[0] || []).map((x: any) => Number(x.vehicle_id)).filter(Boolean);
}

/** Continue the A001, A002, ... stock sequence atomically for newly imported vehicles. */
export async function nextStockNumber(): Promise<string> {
  const conn = await db().getConnection();
  try {
    await conn.beginTransaction();
    const [u]: any = await conn.execute('UPDATE stock_number_sequence SET next_value=LAST_INSERT_ID(next_value+1) WHERE id=1');
    if (!Number(u?.affectedRows)) {
      await conn.execute('INSERT INTO stock_number_sequence(id,next_value) VALUES(1,501)');
      await conn.rollback(); await conn.beginTransaction();
      await conn.execute('UPDATE stock_number_sequence SET next_value=LAST_INSERT_ID(next_value+1) WHERE id=1');
    }
    const [r]: any = await conn.query('SELECT LAST_INSERT_ID() AS n');
    await conn.commit();
    const n = Number(r?.[0]?.n || 0); if (!n) throw new Error('Stock sequence returned no number');
    return 'A' + String(n).padStart(3, '0');
  } catch (e) { try { await conn.rollback(); } catch {} throw e; } finally { conn.release(); }
}
