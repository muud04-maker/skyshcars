// Round 23: advanced vehicle filters — transmission, fuel, steering, engine cc, mileage, color.
const test=require('node:test'); const assert=require('node:assert/strict'); const load=require('./lib.cjs');
const {inventoryIntent,filterInventory,inventoryAnswer}=load('ai-rules/inventory-intent.js');
const {unexplainedTokens}=load('ai-rules/match.js');
const FLEET=[{brand:'Toyota',model:'Prado',category:'car',price_usd:27000,model_year:2019,transmission:'Automatic',fuel_type:'Petrol',steering:'LHD',mileage_km:80000,color:'white',engine:'2.7L',created_at:'2026-01-01'},{brand:'Toyota',model:'Corolla',category:'car',price_usd:5000,model_year:2012,transmission:'Manual',fuel_type:'Petrol',steering:'RHD',mileage_km:120000,color:'black',engine:'1.8L',created_at:'2026-01-01'},{brand:'Kawasaki',model:'Ninja 500',category:'motorcycle',price_usd:5313,model_year:2025,transmission:'Manual',fuel_type:'Petrol',steering:'LHD',mileage_km:1000,color:'green',engine:'451cc',created_at:'2026-01-01'},{brand:'Honda',model:'CB400',category:'motorcycle',price_usd:2034,model_year:2020,transmission:null,fuel_type:'Petrol',steering:'LHD',mileage_km:9000,color:'red',engine:'400cc',created_at:'2026-01-01'}];
test('Round23: 300cc automatic motorcycle → adds cc window and transmission filter honestly',()=>{
  const i=inventoryIntent('I need a 300cc automatic motorcycle',FLEET.map(c=>c.brand));
  assert.equal(i.transmission,'automatic'); assert.ok(i.minCc<=300&&i.maxCc>=300); assert.equal(i.category,'motorcycle');
  assert.equal(filterInventory(FLEET,i).length,0);
  assert.match(inventoryAnswer(i,[],'en',{totalAi:4}).text,/matching those requirements/);
});
test('Round23: left-hand-drive Toyota and automatic cars between 4k and 6k filter correctly',()=>{
  const l=inventoryIntent('I need a left-hand-drive Toyota',FLEET.map(c=>c.brand)); assert.equal(l.steering,'LHD'); assert.ok(filterInventory(FLEET,l).length);
  const a=inventoryIntent('Show me automatic cars between $4,000 and $6,000',FLEET.map(c=>c.brand)); assert.equal(a.transmission,'automatic'); assert.equal(a.category,'car'); assert.equal(a.minPrice,4000); assert.equal(a.maxPrice,6000); assert.equal(filterInventory(FLEET,a).length,0);
});
test('Round23: colour, fuel and mileage filters are applied without inventing data',()=>{
  const b=inventoryIntent('I want a black manual car under 10000',FLEET.map(c=>c.brand)); assert.equal(b.color,'black'); assert.equal(b.transmission,'manual'); assert.equal(filterInventory(FLEET,b).length,1);
  const e=inventoryIntent('I want an electric car',FLEET.map(c=>c.brand)); assert.equal(e.fuel,'electric'); assert.equal(filterInventory(FLEET,e).length,0);
  const mm=inventoryIntent('automatic car under 90000 km',FLEET.map(c=>c.brand)); assert.equal(mm.maxMileage,90000); assert.equal(filterInventory(FLEET,mm).length,1);
});
test('Round23: budget stopwords no longer become missing model names',()=>{
  const u=unexplainedTokens('I want a Honda Fit under $3,000',[{brand:'Honda',model:'CB400'}]);
  assert.ok(!u.includes('under')); assert.ok(!u.includes('dollars'));
});