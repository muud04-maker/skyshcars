// Dec 22 live audit regressions: pasted listing spec fields became fake "missing models";
// the amount guard held legitimate catalogue prices; RHD/cc/automatic filters were ignored.
const test=require('node:test'); const assert=require('node:assert/strict'); const load=require('./lib.cjs');
const fs=require('node:fs'), path=require('node:path');
const {stripSpecFields,isListingPaste,unexplainedTokens,matchVehicles}=load('ai-rules/match.js');
const {inventoryIntent,filterInventory,inventoryAnswer,engineCc,budgetRange}=load('ai-rules/inventory-intent.js');
const {narrowToNamedModel}=load('ai-rules/photo-pick.js');
const {vehicleIntent}=load('ai-rules/vehicle-answer.js');

const BMW={id:1,stock_no:'A558',brand:'BMW',model:'X1',trim_name:'xDrive20Li Zunxiang Edition',model_year:2018,category:'car',price_usd:11606,transmission:'8-speed automatic',fuel_type:'petrol',engine:'2.0T 192 hp L4',steering:'LHD',created_at:'2026-12-01'};
const VENUCIA={id:2,stock_no:'A557',brand:'Venucia',model:'T90',trim_name:null,model_year:2018,category:'car',price_usd:4188,transmission:'manual',fuel_type:'petrol',engine:'2.0L',steering:'LHD',created_at:'2026-12-01'};
const COROLLA={id:3,stock_no:'A226',brand:'Toyota',model:'Corolla',trim_name:'1.6 CVT GL Automatic petrol',model_year:2014,category:'car',price_usd:1739,transmission:'CVT',fuel_type:'petrol',engine:null,steering:'LHD',created_at:'2026-12-01'};
const YARIS={id:4,stock_no:'A555',brand:'Toyota',model:'Yaris L',trim_name:'Zhixuan X',model_year:2021,category:'car',price_usd:8594,transmission:'Automatic',fuel_type:'petrol',engine:'1.5L',steering:'LHD',created_at:'2026-12-01'};
const BIKE={id:5,stock_no:'A559',brand:'Kawasaki',model:'Ninja 400',trim_name:null,model_year:2021,category:'motorcycle',price_usd:3594,transmission:'manual',fuel_type:'petrol',engine:'400cc',steering:'LHD',created_at:'2026-12-01'};
const FLEET=[BMW,VENUCIA,COROLLA,YARIS,BIKE];

const BMW_TITLE='BMW X1 xDrive20Li Zunxiang Edition 2018 2.0T Automatic petrol · Manufacturer: BMW Brilliance · Manufacturing date: June 2018 · Engine: 2.0T 192 hp L4 · Transmission: 8-speed automatic · Displacement: 2.0L · Color: White · Actual mileage: 70,000 km · Price: $11,606 USD';
const VENUCIA_TITLE='Venucia T90 2018 2.0L Manual petrol · Manufacturer: Dongfeng Venucia · Manufacturing date: 2018 · Engine: 2.0L · Transmission: Manual · Displacement: 2.0L · Insurance: March 2027 · Price: $4,188 USD';

test('Dec22: a pasted listing is stripped to its vehicle heading before matching and budgeting',()=>{
  assert.ok(isListingPaste(BMW_TITLE));
  assert.equal(isListingPaste('Do you have a Toyota Corolla?'),false);
  assert.ok(!/Manufacturer|Insurance|Price/.test(stripSpecFields(BMW_TITLE)));
  assert.match(stripSpecFields(BMW_TITLE),/^BMW X1 xDrive20Li Zunxiang Edition 2018/);
  assert.equal(budgetRange(BMW_TITLE),null,'a Price field is not a budget');
  assert.equal(budgetRange(VENUCIA_TITLE),null);
  assert.equal(budgetRange('Budget is 10 000').maxPrice,10000,'real budget wording still works');
  const i=inventoryIntent(BMW_TITLE,['BMW','Venucia','Toyota']);
  assert.equal(i.brand,'BMW'); assert.equal(i.maxPrice,undefined); assert.equal(i.maxYear,2018);
  assert.equal(i.transmission,'automatic');
  const m=filterInventory(FLEET,i); assert.deepEqual(m.map(x=>x.stock_no),['A558']);
  assert.deepEqual(unexplainedTokens(BMW_TITLE,[BMW]),[],'no fake missing model from spec fields');
});
test('Dec22: Venucia title keeps the exact unit and does not read Insurance 2027 as model year',()=>{
  const i=inventoryIntent(VENUCIA_TITLE,['BMW','Venucia','Toyota']);
  assert.equal(i.brand,'Venucia');
  assert.equal(i.maxYear,2018); assert.equal(i.maxPrice,undefined);
  const m=filterInventory(FLEET,i); assert.deepEqual(m.map(x=>x.stock_no),['A557']);
  assert.deepEqual(unexplainedTokens(VENUCIA_TITLE,[VENUCIA]),[]);
});
test('Dec22: specs, plurals and one-letter typos are not missing models',()=>{
  assert.deepEqual(unexplainedTokens('Are these Toyota corrola models?',[COROLLA]),[]);
  assert.deepEqual(unexplainedTokens('Toyota Yaris\nFour cylinder',[YARIS]),[]);
  const miss=unexplainedTokens('Toyota Caminova',[COROLLA]);
  assert.ok(miss.includes('caminova'),'a genuinely missing model is still reported');
  const one=matchVehicles('I want the 2018 MT_09',[{id:9,stock_no:'A553',brand:'Yamaha MT-09',model:'Yamaha MT-09',model_year:2015}]);
  assert.equal(one.kind==='one'||one.kind==='none',true);
});
test('Dec22: right-hand drive, cc and automatic filters are enforced from live fields',()=>{
  const i=inventoryIntent('automatic Toyota SUV right hand drive',['Toyota']);
  assert.equal(i.steering,'RHD'); assert.equal(i.transmission,'automatic'); assert.equal(i.bodyType,'suv');
  assert.equal(filterInventory(FLEET,i).length,0,'LHD cars cannot answer an RHD request');
  assert.equal(inventoryIntent('not left hand drive cars',['Toyota']).steering,'RHD');
  const cc=inventoryIntent('300cc automatic motorcycle under $4000',['Kawasaki']);
  assert.ok(cc.minCc <= 300 && cc.maxCc >= 300, '300cc becomes a ±15% window');
  assert.equal(cc.transmission,'automatic'); assert.equal(cc.category,'motorcycle');
  assert.equal(filterInventory([BIKE],cc).length,0,'400cc manual must not match 300cc automatic');
  const ok={...BIKE,id:6,stock_no:'A600',engine:'300cc',transmission:'automatic'};
  assert.equal(filterInventory([BIKE,ok],cc).length,1);
  assert.equal(engineCc({engine:'1.5L'}),1500); assert.equal(engineCc({engine:'600cc'}),600); assert.equal(engineCc({engine:'2.0L'}),2000); assert.equal(engineCc({engine:'Electric'}),null);
  const no=inventoryAnswer(cc,[],'en',{totalAi:5});
  assert.match(no.text,/300cc/); assert.match(no.text,/automatic/);
});
test('Dec22: a shown shortlist ends with a real next step, not the budget question again',()=>{
  const a=inventoryAnswer({kind:'brand',brand:'Toyota'},[COROLLA],'en',{totalAi:5}).text;
  assert.match(a,/Which one do you like\? Tell me the model or the price/);
  assert.doesNotMatch(a,/Tell me your budget or preferred brand/);
  assert.doesNotMatch(a,/stock number/i);
});
test('Dec22: live guard fixes are wired into the composer',()=>{
  const src=fs.readFileSync(path.join(__dirname,'..','..','src/lib/sales-compose.ts'),'utf8');
  assert.ok(!src.includes('catalogAmountText') && !src.includes('fxVerifiedText, i.words'),'no unrelated catalogue prices or customer text in the amount allowlist');
  assert.ok(src.includes('isListingPaste(invText)') && src.includes('proseLike'),'pasted listings/prose never become missing-model labels');
  assert.ok(src.includes("dm.kind === 'one'"),'model-only queries resolve from the live catalog');
  assert.ok(src.includes('i.conversationId') && src.includes("setCurrentCar(Number(i.conversationId), Number(v.id), 'match')"),'model-only match remembers the selected unit');
});

test('Dec22: the 2018 MT-09 query resolves to the 2018 unit, not a 2015 of the same model',()=>{
  const fleet=[
    {id:10,stock_no:'A553',brand:'Yamaha',model:'MT-09',trim_name:'847cc',model_year:2015,category:'motorcycle',price_usd:4500},
    {id:11,stock_no:'A341',brand:'Yamaha MT-09',model:'Yamaha MT-09',trim_name:null,model_year:2018,category:'motorcycle',price_usd:6515},
    {id:12,stock_no:'A343',brand:'Yamaha MT-09',model:'Yamaha MT-09',trim_name:null,model_year:2016,category:'motorcycle',price_usd:4833},
  ];
  const m=matchVehicles('I want the 2018 MT_09',fleet);
  assert.equal(m.kind,'one'); assert.equal(m.vehicle.stock_no,'A341'); assert.equal(m.vehicle.model_year,2018);
});
test('Dec22: "Toyota Yaris" and "corrola" narrow the brand list to the named model',()=>{
  const toyotas=[COROLLA,YARIS,{id:20,stock_no:'A550',brand:'Toyota',model:'RAV4',model_year:2024,category:'car',price_usd:27500}];
  const y=narrowToNamedModel(toyotas,'Toyota Yaris Four cylinder');
  assert.deepEqual(y.map(x=>x.stock_no),['A555']);
  const c=narrowToNamedModel(toyotas,'Are these Toyota corrola models?');
  assert.ok(c.length>=1 && c.every(x=>/corolla/i.test(String(x.model))),'corrola should narrow to Corolla');
});

test('Dec22: "shipping cost and delivery time" is a shipping question, not a price question',()=>{
  assert.equal(vehicleIntent('Yeah, I would like you to check the shipping cost and delivery time to Rwanda.'),'shipping');
  assert.equal(vehicleIntent('what is the price?'),'price');
  assert.equal(vehicleIntent('can you ship it to Kenya?'),'shipping');
  const src=fs.readFileSync(path.join(__dirname,'..','..','src/lib/sales-compose.ts'),'utf8');
  assert.ok(src.includes('else if (!inv && i.conversationId != null && !vehicleIntent(i.words))'),'model-only branch must not answer shipping/details questions with plain specs');
  assert.ok(src.includes('narrowedByNamedModel'),'named-model family narrowing is accepted');
});
