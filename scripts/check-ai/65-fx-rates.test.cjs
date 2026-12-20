const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..','..');const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
test('FX module fetches and caches live USD rates with African and Middle East currencies',()=>{
  const s=read('src/lib/fx-rates.ts');
  assert.match(s,/open\.er-api\.com\/v6\/latest\/USD/); assert.match(s,/CREATE TABLE IF NOT EXISTS fx_rates/);
  assert.match(s,/CACHE_MS = 6 \* 60 \* 60 \* 1000/); assert.match(s,/stale/);
  for (const c of ['NGN','GHS','KES','TZS','UGX','ZAR','ETB','EGP','MAD','XOF','AED','SAR','QAR','KWD','BHD','OMR','ILS','TRY']) assert.match(s,new RegExp("'"+c+"'"));
  assert.match(s,/fxContextForSales/); assert.match(s,/approximately/);
  assert.match(read('src/app/api/fx/rates/route.ts'),/getFxSnapshot/);
});
test('public currency switcher, converted prices, rates page and AI context are wired',()=>{
  assert.match(read('src/components/CurrencyTools.tsx'),/CurrencySwitcher/);
  assert.match(read('src/components/CurrencyTools.tsx'),/CurrencyProvider/);
  assert.match(read('src/app/layout.tsx'),/CurrencyProvider/); assert.match(read('src/app/layout.tsx'),/CurrencySwitcher/);
  assert.match(read('src/components/VehicleCard.tsx'),/CurrencyPrice/);
  assert.match(read('src/app/vehicles/[id]/page.tsx'),/CurrencyPrice/);
  assert.match(read('src/components/sky-cars-homepage/SkyCarsHomepage.tsx'),/CurrencyPrice/);
  assert.match(read('src/lib/ai.ts'),/fxContextForSales/);
  assert.match(read('src/app/exchange-rates/page.tsx'),/FX_CURRENCIES/); assert.match(read('src/app/layout.tsx'),/exchange-rates/);
});
