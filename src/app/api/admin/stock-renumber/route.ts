import { db, one, rows } from '../../../../lib/db';
import { isAdmin, getAdminSession } from '../../../../lib/admin';
import { ensureStockAliasSchema, stockAliasKey } from '../../../../lib/stock-alias';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!await isAdmin()) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  await ensureStockAliasSchema();
  const probeAlias=new URL(req.url).searchParams.get('alias');
  if(probeAlias){ const ar=await one<any>('SELECT alias_key,vehicle_id,old_stock_no FROM vehicle_stock_aliases WHERE alias_key=? LIMIT 1',[stockAliasKey(probeAlias)]); let pv:any=null; try{pv=await (await import('../../../../lib/vehicles')).publicVehicleByStockOrUrl('stock '+probeAlias);}catch(e:any){pv={error:String(e?.message||e)}} return Response.json({ok:true,probeAlias,key:stockAliasKey(probeAlias),alias:ar||null,vehicle:pv?{id:pv.id,stock_no:pv.stock_no,status:pv.status,error:pv.error}:null}); }
  const v = await rows<any>('SELECT id,stock_no,status FROM vehicles ORDER BY id');
  const statuses: Record<string, number> = {}; for (const x of v) statuses[String(x.status||'')] = (statuses[String(x.status||'')]||0)+1;
  const a: any = await one<any>('SELECT COUNT(*) n FROM vehicle_stock_aliases');
  return Response.json({ ok: true, total: v.length, statuses, allNumericIdStyle: v.every(x => String(x.stock_no) === String(x.id)), aliases: Number(a?.n||0), sample: v.slice(0,5).map(x => ({ id: x.id, stock_no: x.stock_no })) });
}

export async function POST(req: Request) {
  if (!await isAdmin()) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  if (b.action === 'undo_reseed') {
    const seedData = (await import('../../../../../data/v16_last_50.json')).default as any[];
    const codes = seedData.map(x => String(x.stock_no));
    const ph = codes.map(() => '?').join(',');
    const dupes: any[] = await rows<any>(`SELECT id,stock_no,status,brand,model,model_year FROM vehicles WHERE stock_no IN (${ph})`, codes);
    if (!dupes.length) return Response.json({ ok: true, duplicates: 0, note: 'No V16 duplicate rows remain.' });
    const keys = [...new Set(dupes.map(x => stockAliasKey(x.stock_no)))];
    const al: any[] = await rows<any>(`SELECT alias_key,vehicle_id FROM vehicle_stock_aliases WHERE alias_key IN (${keys.map(() => '?').join(',')})`, keys);
    const orig = new Set(al.map(x => Number(x.vehicle_id)));
    const doomed = dupes.filter(x => !orig.has(Number(x.id)) && al.some(a => stockAliasKey(x.stock_no) === a.alias_key && Number(a.vehicle_id) !== Number(x.id)));
    if (doomed.length !== dupes.length) return Response.json({ error: 'Not all candidates are confirmed duplicates - nothing deleted', candidates: dupes.length, confirmed: doomed.length });
    const ids = doomed.map(x => Number(x.id)); const iph = ids.map(() => '?').join(',');
    const deps: any = await one<any>(`SELECT (SELECT COUNT(*) FROM vehicle_media WHERE vehicle_id IN (${iph})) media, (SELECT COUNT(*) FROM inventory_import_items WHERE vehicle_id IN (${iph})) imports`, [...ids, ...ids]);
    if (Number(deps?.media || 0) || Number(deps?.imports || 0)) return Response.json({ error: 'Duplicate rows have linked media/imports - not deleted', deps });
    await db().execute(`DELETE FROM vehicles WHERE id IN (${iph})`, ids);
    return Response.json({ ok: true, deleted: ids.length, ids, note: 'Old V16 seed duplicates removed; original vehicles now use A-series stock numbers.' });
  }
  if (b.confirm !== 'RENUMBER_ALL_VEHICLES') return Response.json({ error: 'Confirmation required: confirm = RENUMBER_ALL_VEHICLES' }, { status: 400 });
  await ensureStockAliasSchema();
  const conn = await db().getConnection();
  try {
    await conn.beginTransaction();
    const [vr]: any = await conn.query('SELECT id,stock_no,status FROM vehicles ORDER BY id FOR UPDATE');
    const rowsNow: any[] = vr || [];
    if (rowsNow.length === 0) { await conn.rollback(); return Response.json({ error: 'No vehicles found' }, { status: 400 }); }
    if (rowsNow.every((x: any) => String(x.stock_no) === String(x.id))) { await conn.rollback(); return Response.json({ ok: true, alreadyApplied: true, total: rowsNow.length }); }
    // Preserve every old code (plus digit/SC variants) so customer references still resolve.
    const aliasMap = new Map<string, { id: number; old: string }>();
    for (const x of rowsNow) {
      const old = String(x.stock_no || '').trim(); if (!old) continue;
      const keys = [stockAliasKey(old)];
      if (/^\d+$/.test(old)) { keys.push('SC' + old, 'SC' + old.padStart(5, '0')); }
      for (const k of keys) if (k && !aliasMap.has(k)) aliasMap.set(k, { id: Number(x.id), old });
    }
    const pairs = [...aliasMap.entries()];
    for (let i = 0; i < pairs.length; i += 200) {
      const part = pairs.slice(i, i + 200);
      const sql = 'INSERT IGNORE INTO vehicle_stock_aliases(alias_key,vehicle_id,old_stock_no) VALUES ' + part.map(() => '(?,?,?)').join(',');
      const args: any[] = []; for (const [k, v] of part) args.push(k, v.id, v.old);
      await conn.execute(sql, args);
    }
    // Two-phase update avoids unique collisions when an old numeric code equals another vehicle's new code.
    await conn.query("UPDATE vehicles SET stock_no=CONCAT('__SKYRENUM__',id)");
    const assigned: any[] = [];
    for (let i = 0; i < rowsNow.length; i++) {
      const code = 'A' + String(i + 1).padStart(3, '0');
      await conn.execute('UPDATE vehicles SET stock_no=? WHERE id=?', [code, Number(rowsNow[i].id)]);
      assigned.push({ id: Number(rowsNow[i].id), old: rowsNow[i].stock_no, stock_no: code, status: rowsNow[i].status });
    }
    await conn.execute('CREATE TABLE IF NOT EXISTS stock_number_sequence (id TINYINT PRIMARY KEY, next_value INT NOT NULL)');
    await conn.execute('INSERT INTO stock_number_sequence(id,next_value) VALUES(1,?) ON DUPLICATE KEY UPDATE next_value=GREATEST(next_value,VALUES(next_value))', [rowsNow.length]);
    await conn.commit();
    const actor = (await getAdminSession().catch(() => null))?.email || 'admin';
    try { await db().execute('INSERT INTO audit_logs(actor,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)', [actor, 'stock_renumber_all', 'vehicles', 0, JSON.stringify({ total: rowsNow.length, first: assigned.slice(0, 5), last: assigned.slice(-3), aliases: pairs.length })]); } catch {}
    return Response.json({ ok: true, total: rowsNow.length, aliases: pairs.length, first: assigned.slice(0, 10), last: assigned.slice(-3), note: 'All statuses included. Old codes preserved in vehicle_stock_aliases.' });
  } catch (e: any) { try { await conn.rollback(); } catch {} return Response.json({ error: String(e?.message || e).slice(0, 500) }, { status: 500 }); } finally { conn.release(); }
}
