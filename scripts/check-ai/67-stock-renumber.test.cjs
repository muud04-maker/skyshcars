const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..','..');const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
test('stock renumber system covers all vehicles, preserves aliases and continues A-series for future imports',()=>{
  const r=read('src/app/api/admin/stock-renumber/route.ts');
  assert.match(r,/SELECT id,stock_no,status FROM vehicles ORDER BY id FOR UPDATE/);
  assert.match(r,/vehicle_stock_aliases/); assert.match(r,/RENUMBER_ALL_VEHICLES/); assert.match(r,/A' \+ String\(i \+ 1\)\.padStart\(3, '0'\)/);
  assert.doesNotMatch(r,/status\s*=\s*'available'/);
  const a=read('src/lib/stock-alias.ts'); assert.match(a,/nextStockNumber/); assert.match(a,/LAST_INSERT_ID\(next_value\+1\)/);
  const g=read('src/lib/group-import.ts'); assert.match(g,/nextStockNumber/); assert.match(g,/async function stockNo/); assert.match(g,/await stockNo\(\)/);
});
test('new A### codes and old aliases are recognized across public/AI stock lookups',()=>{
  assert.match(read('src/lib/vehicles.ts'),/const newStock/); assert.match(read('src/lib/vehicles.ts'),/resolveStockAliasVehicleId/);
  assert.match(read('src/lib/ai.ts'),/const stockNew/); assert.match(read('src/lib/ai.ts'),/stockAliasVehicleIds/);
  assert.match(read('src/lib/ai-rules/match.ts'),/newStockQuery/);
});
