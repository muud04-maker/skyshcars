// Dec 22 (part 2): the new two-vehicle Facebook ad + natural model/price language (never ask stock no).
const test=require('node:test'); const assert=require('node:assert/strict'); const load=require('./lib.cjs');
const fs=require('node:fs'), path=require('node:path');
const {matchVehicles}=load('ai-rules/match.js');
const {inventoryAnswer}=load('ai-rules/inventory-intent.js');
const {clarifyVehicle}=load('ai-rules/vehicle-answer.js');
const {enforcePhotoHonesty}=load('ai-rules/photo-guard.js');
const compose=load('sales-compose.js');

test('Dec22b: customers are never asked for a stock number - model/price is how the team talks',()=>{
  const a=inventoryAnswer({kind:'brand',brand:'Kawasaki'},[{id:1,stock_no:'A559',brand:'Kawasaki',model:'Ninja 400',model_year:2021,price_usd:3594,category:'motorcycle'}],'en',{totalAi:5}).text;
  assert.ok(/model or the price/i.test(a)); assert.ok(!/stock number/i.test(a));
  assert.ok(!/stock number/i.test(clarifyVehicle('en'))); assert.ok(/model name or the price/i.test(clarifyVehicle('en')));
  const ph=enforcePhotoHonesty('Sending you the photos now.',{status:'no_vehicle'}).text;
  assert.ok(!/stock number/i.test(ph)); assert.ok(/model name or the price/i.test(ph));
  const src=fs.readFileSync(path.join(__dirname,'..','..','src/lib/ai.ts'),'utf8');
  assert.ok(!/Send me the model or stock number/i.test(src));
  assert.ok(!/name the model or send the stock number/i.test(src));
  assert.ok(/never ask the customer for one/i.test(src),'prompt: show stock no beside a vehicle, never request it');
});

test('Dec22b: a lone token inside a longer model is not strong model evidence (Eado PLUS bug)',()=>{
  const eado={id:1,stock_no:'A487',brand:'Changan',model:'Eado PLUS',trim_name:null,model_year:2020,category:'car',price_usd:5469};
  const r=matchVehicles('Bonjour ! Puis-je en savoir plus à ce sujet ?',[eado]);
  assert.notEqual(r.strongName,true,'the word plus inside Eado PLUS must not be strong name evidence');
  const mt={id:2,stock_no:'A341',brand:'Yamaha MT-09',model:'Yamaha MT-09',trim_name:null,model_year:2018,category:'motorcycle',price_usd:6515};
  const r2=matchVehicles('I want the 2018 MT_09',[mt]);
  assert.equal(r2.kind,'one'); assert.equal(r2.strongName,true);
});

test('Dec22b: a shared ad campaign returns its exact advertised vehicles (Ninja 400 + BMW X1)',()=>{
  const note=compose.referralNote({referral:true, referralVehicle:null, referralCandidates:[
    {id:116774,stock_no:'A559',brand:'Kawasaki',model:'Ninja 400',model_year:2021,price_usd:3594,category:'motorcycle'},
    {id:116773,stock_no:'A558',brand:'BMW',model:'X1',trim_name:'xDrive20Li Zunxiang Edition',model_year:2018,price_usd:11606,category:'car'},
  ], welcomeDue:false});
  assert.ok(note.includes('2021 Kawasaki Ninja 400')); assert.ok(note.includes('$3,594'));
  assert.ok(note.includes('2018 BMW X1 xDrive20Li Zunxiang Edition')); assert.ok(note.includes('$11,606'));
  assert.ok(/search the live AI catalog/i.test(note)); assert.ok(/NEVER ask for a stock number/i.test(note));
  const ads=fs.readFileSync(path.join(__dirname,'..','..','src/lib/ad-campaigns.ts'),'utf8');
  assert.ok(ads.includes('activeAdVehiclesForSource'));
  const refs=fs.readFileSync(path.join(__dirname,'..','..','src/lib/referrals.ts'),'utf8');
  assert.ok(refs.includes('activeAdVehiclesForSource'));
  assert.ok(refs.indexOf('activeAdVehiclesForSource') < refs.indexOf('const text = [r.headline'),'campaign shortlist is used before generic text matching');
  assert.ok(refs.includes("method: 'campaign'") && refs.includes('candidates: cands'));
});

test('Dec22b: \"that motorcycle\" photo follow-up respects the category from the shortlist',()=>{
  const src=fs.readFileSync(path.join(__dirname,'..','..','src/lib/ai.ts'),'utf8');
  assert.ok(src.includes("=== 'motorcycle'") && src.includes("=== 'car'") && src.includes('let picks = listed'),'photo shortlist respects motorcycle/car wording');
});

test('Dec23: staff Kawasaki Ninja 400 message resolves the shared 400 tie to the named unit',()=>{
 const z400={id:116748,stock_no:'A533',model_year:2021,brand:'Kawasaki',model:'Z400',trim_name:'400cc',price_usd:2938,category:'motorcycle'};
 const ninja={id:116774,stock_no:'A559',model_year:2021,brand:'Kawasaki',model:'Ninja 400',trim_name:null,price_usd:3594,category:'motorcycle'};
 const r=matchVehicles('Motorcycle 🏍️🏍️🏍️ Kawasaki Ninja 400 2021 400cc · Price: $3,594 USD',[z400,ninja]);
 assert.equal(r.kind,'one'); assert.equal(r.vehicle.stock_no,'A559'); assert.equal(r.strongName,true);
 const g=matchVehicles('Bonjour ! Puis-je en savoir plus à ce sujet ?',[z400,ninja]); assert.notEqual(g.strongName,true);
});
