const test=require('node:test'); const assert=require('node:assert/strict'); const load=require('./lib.cjs');
const {inventoryIntent,filterInventory,inventoryAnswer}=load('ai-rules/inventory-intent.js');
const cars=[{stock_no:'A1',brand:'Honda',model:'CBR600',category:'motorcycle',model_year:2008,price_usd:3250,created_at:'2026-01-01'},{stock_no:'A2',brand:'Honda',model:'XR-V',category:'car',model_year:2020,price_usd:8500,created_at:'2026-01-01'},{stock_no:'A3',brand:'Kawasaki',model:'Ninja 500',category:'motorcycle',model_year:2025,price_usd:5313,created_at:'2026-01-01'},{stock_no:'A4',brand:'BMW',model:'R nineT',category:'motorcycle',model_year:2024,price_usd:12313,created_at:'2026-01-01'},{stock_no:'A5',brand:'Yamaha',model:'R6',category:'motorcycle',model_year:2013,price_usd:4188,created_at:'2026-01-01'},{stock_no:'A6',brand:'Suzuki',model:'GSX250',category:'motorcycle',model_year:2020,price_usd:1942,created_at:'2026-01-01'}];
test('multi-brand motorcycle search uses all brands and does not mix cars',()=>{const i=inventoryIntent('I need motorcycles Yamaha, Honda, Suzuki', [...new Set(cars.map(c=>c.brand))]); const m=filterInventory(cars,i); assert.deepEqual(i.brands.sort(),['Honda','Suzuki','Yamaha']); assert.equal(i.category,'motorcycle'); assert.equal(m.length,3); assert.ok(m.every(c=>c.category==='motorcycle')); assert.doesNotMatch(inventoryAnswer(i,m,'en').text,/Toyota options|Honda Motorcycles Yamaha Suzuki/);});
test('after 2022 and 2023+ filter years; budget range is not a year',()=>{const i=inventoryIntent('motorcycles after 2022',[]); assert.equal(i.minYear,2023); let m=filterInventory(cars,i); assert.ok(m.length&&m.every(c=>c.model_year>=2023)); const b=inventoryIntent('Honda motorcycles between 2000 and 5000',[...new Set(cars.map(c=>c.brand))]); assert.equal(b.minYear,undefined); assert.equal(b.minPrice,2000); assert.equal(b.maxPrice,5000); assert.ok(filterInventory(cars,b).length>=1);});
test('Honda motorcycles never fall back to Honda cars',()=>{const i=inventoryIntent('Honda motorcycles', ['Honda']); assert.equal(i.category,'motorcycle'); const m=filterInventory(cars,i); assert.ok(m.length&&m.every(c=>c.category==='motorcycle'));});


test('BMW brand-word hijack: dirty model=BMW must not drop real BMW motorcycles',()=>{
  const pick=load('ai-rules/photo-pick.js');
  const b=[{id:1,stock_no:'A471',brand:'Kawasaki BMW',model:'Kawasaki BMW',category:'motorcycle',model_year:2011,price_usd:2188},{id:2,stock_no:'A430',brand:'BMW',model:'R nineT Pure',category:'motorcycle',model_year:2024,price_usd:12313},{id:3,stock_no:'A403',brand:'BMW F700GS',model:'BMW F700GS',category:'motorcycle',model_year:2014,price_usd:4031},{id:4,stock_no:'A361',brand:'BMW S1000R',model:'BMW S1000R',category:'motorcycle',model_year:2016,price_usd:5758}];
  assert.equal(pick.narrowToNamedModel(b,'Do you have BMW motorcycles?').length,4);
});


test('budget $1800 parsed as maxPrice and filters expensive bikes out',()=>{
  const {inventoryIntent,filterInventory}=load('ai-rules/inventory-intent.js');
  const i=inventoryIntent('I need a cheap Yamaha or Honda motorcycle, budget $1800', ['Yamaha','Honda']);
  assert.equal(i.maxPrice,1800); assert.equal(i.category,'motorcycle');
  const c=[{brand:'Yamaha',model:'R6',category:'motorcycle',price_usd:4188},{brand:'Honda',model:'CB400',category:'motorcycle',price_usd:1800},{brand:'Yamaha',model:'FZ8N',category:'motorcycle',price_usd:3906}];
  assert.equal(filterInventory(c,i).length,1);
});
