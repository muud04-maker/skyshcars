import { db, one } from './db';
let ready: Promise<void> | null = null;
export function ensureHomeBudgetSchema() {
  if (!ready) ready = db().execute(`CREATE TABLE IF NOT EXISTS home_budget_picks(
    pick_date DATE PRIMARY KEY, car_ids JSON NOT NULL, moto_ids JSON NOT NULL,
    selected_by VARCHAR(80) NOT NULL DEFAULT 'work-agent-daily-picker',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).then(() => undefined).catch(e => { ready = null; throw e; });
  return ready;
}
function dayKey() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date()); }
function ids(v: any): number[] { try { const a = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(a) ? a.map(Number).filter(Boolean) : []; } catch { return []; } }
function hash(day: string, id: number) { let h = 2166136261; for (const ch of day + ':' + id) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
/**
 * Work Agent daily budget picks: exactly two real available cars and two cheap motorcycles under $5,000.
 * The picks are stored per Asia/Shanghai calendar day. Yesterday's picks are preferred to rotate out.
 */
export async function pickDailyBudget(items: any[]) {
  await ensureHomeBudgetSchema();
  const day = dayKey();
  const eligible = (items || []).filter((x) => Number(x?.raw?.price_usd) > 0 && Number(x.raw.price_usd) <= 5000 && x?.card);
  const cars = eligible.filter((x) => String(x.raw.category || '') === 'car');
  const motos = eligible.filter((x) => String(x.raw.category || '') === 'motorcycle');
  if (cars.length < 2 || motos.length < 2) return [];
  const existing = await one<any>('SELECT car_ids,moto_ids,selected_by FROM home_budget_picks WHERE pick_date=?', [day]);
  const findBy = (idsArr: number[]) => idsArr.map((id) => eligible.find((x) => Number(x.raw.id) === id)).filter(Boolean);
  const oldCars = findBy(ids(existing?.car_ids)); const oldMotos = findBy(ids(existing?.moto_ids));
  if (oldCars.length === 2 && oldMotos.length === 2) return [...oldCars, ...oldMotos];
  const prev = await one<any>('SELECT car_ids,moto_ids FROM home_budget_picks WHERE pick_date<? ORDER BY pick_date DESC LIMIT 1', [day]);
  const prevCars = new Set(ids(prev?.car_ids)); const prevMotos = new Set(ids(prev?.moto_ids));
  const choose = (pool: any[], prevSet: Set<number>) => {
    let fresh = pool.filter((x) => !prevSet.has(Number(x.raw.id)));
    if (fresh.length < 2) fresh = pool.slice();
    const unique = [...new Map(fresh.map((x) => [String(x.card?.title || x.raw.id), x])).values()];
    const ranked = (unique.length >= 2 ? unique : fresh).sort((a, b) => hash(day, Number(a.raw.id)) - hash(day, Number(b.raw.id)));
    return ranked.slice(0, 2);
  };
  const pickedCars = choose(cars, prevCars); const pickedMotos = choose(motos, prevMotos);
  if (pickedCars.length < 2 || pickedMotos.length < 2) return [];
  await db().execute(`INSERT INTO home_budget_picks(pick_date,car_ids,moto_ids,selected_by) VALUES(?,?,?,'work-agent-daily-picker') ON DUPLICATE KEY UPDATE car_ids=VALUES(car_ids),moto_ids=VALUES(moto_ids),selected_by=VALUES(selected_by)`,
    [day, JSON.stringify(pickedCars.map((x) => Number(x.raw.id))), JSON.stringify(pickedMotos.map((x) => Number(x.raw.id)))]);
  return [...pickedCars, ...pickedMotos];
}
