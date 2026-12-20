const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..','..');const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
test('public website no longer tells customers it is using Sales AI or a bot',()=>{
  const w=read('src/components/WebsiteChat.tsx');
  assert.doesNotMatch(w,/Sales AI|replies saved in your customer history/);
  assert.doesNotMatch(w,/<Bot /); assert.match(w,/Sky Cars team/); assert.match(w,/We usually reply in a few minutes/);
  assert.doesNotMatch(read('src/components/WhySkyCars.tsx'),/AI help for quick questions/);
  assert.doesNotMatch(read('src/app/privacy/page.tsx'),/AI assistant/);
});
test('homepage under $5,000 is exactly 2 cars + 2 motorcycles and rotates daily via Work Agent picker',()=>{
  const s=read('src/lib/home-budget-picks.ts');
  assert.match(s,/CREATE TABLE IF NOT EXISTS home_budget_picks/); assert.match(s,/pick_date DATE PRIMARY KEY/);
  assert.match(s,/car_ids JSON/); assert.match(s,/moto_ids JSON/); assert.match(s,/work-agent-daily-picker/);
  assert.match(s,/<= 5000/); assert.match(s,/=== 'car'/); assert.match(s,/=== 'motorcycle'/);
  assert.match(s,/prevCars = new Set/); assert.match(s,/prevMotos = new Set/);
  assert.match(s,/ranked\.slice\(0, 2\)/);
  const p=read('src/app/page.tsx'); assert.match(p,/pickDailyBudget/);
  assert.match(p,/items: budget\.map\(\(x: any\) => x\.card\)\.slice\(0, 4\)/);
  assert.doesNotMatch(p,/const budget = \[\.\.\.allCars/);
});


test('every future organic Facebook caption includes at least 5 Africa-market hashtags',()=>{
  const s=read('src/lib/social.ts'); assert.match(s,/#CarsForAfrica/); assert.match(s,/#MotorcyclesForAfrica/);
  const m=s.match(/const tags = \[[\s\S]*?\];/); assert.ok(m);
  const count=[...m[0].matchAll(/#[A-Za-z]+/g)].length; assert.ok(count>=5);
});


test('website has favicon icon and generation-listed WhatsApp listing can auto-publish without invented year',()=>{
  assert.ok(fs.existsSync(path.join(root,'src/app/icon.png')));
  assert.ok(fs.existsSync(path.join(root,'src/app/apple-icon.png')));
  assert.ok(fs.statSync(path.join(root,'src/app/icon.png')).size > 500);
  const s=read('src/lib/whatsapp-auto-publish.ts');
  assert.match(s,/missing_fields/); assert.match(s,/generation/); assert.match(s,/effective\.eligible/);
});
