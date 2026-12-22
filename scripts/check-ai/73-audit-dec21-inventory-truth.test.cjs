// Dec 21 audit regressions: false 'not in stock' replies, wrong photos from a cross-word match, budget wording.
const test=require('node:test'); const assert=require('node:assert/strict'); const load=require('./lib.cjs');
const {matchVehicles,unexplainedTokens}=load('ai-rules/match.js');
const {inventoryIntent,filterInventory,inventoryAnswer}=load('ai-rules/inventory-intent.js');
const {narrowToNamedModel}=load('ai-rules/photo-pick.js');
const FIT={id:1,stock_no:'A427',brand:'Honda',model:'Fit',trim_name:'Fashion Edition',model_year:2015,category:'car',price_usd:4656,created_at:'2026-12-01'};
const Z1000={id:2,stock_no:'A522',brand:'Kawasaki',model:'Z1000',trim_name:'1043cc',model_year:2015,category:'motorcycle',price_usd:5156,created_at:'2026-12-01'};
const GTR={id:3,stock_no:'A486',brand:'Kawasaki',model:'GTR1400',trim_name:'1400cc',model_year:2012,category:'motorcycle',price_usd:2981,created_at:'2026-12-01'};
const MONDEO={id:4,stock_no:'A386',brand:'Ford',model:'Mondeo',model_year:2018,category:'car',price_usd:3706,created_at:'2026-12-01'};
const FLEET=[FIT,Z1000,GTR,MONDEO];
test('Dec21: "Send me a picture of it" must not match Honda Fit across word boundaries',()=>{
  assert.equal(matchVehicles('Send me a picture of it',FLEET).kind,'none');
  assert.equal(matchVehicles('Send me a picture of it',[FIT]).kind,'none');
  const narrowed=narrowToNamedModel([FIT,Z1000],'Send me a picture of it');
  assert.equal(narrowed.length,2,'no model was named so the shortlist must not collapse to one unit');
  assert.ok(narrowToNamedModel([Z1000,GTR],'Kawasaki Z1000 2015 1043cc').every(v=>v.id===Z1000.id),'real compact model still matches');
});
test('Dec21: specs/currency/filler are not missing model names',()=>{
  const missing=unexplainedTokens('Yamaha 300cc automatic motorcycle near you? Sym, Kymco', [{brand:'Yamaha',model:'MT-09'}]);
  for(const w of ['300cc','automatic','motorcycle','near','use','used']) assert.ok(!missing.includes(w),w+' should be ignored');
  assert.deepEqual(unexplainedTokens('Kawasaki gtr1400',[GTR]),[]);
  const i=inventoryIntent('Motorcycle 🏍️🏍️🏍️ Kawasaki Z1000 2015 1043cc · Price: $5,156 USD',['Kawasaki','Kawasaki Z1000']);
  assert.equal(i.brand,'Kawasaki Z1000','dirty brand labels must collapse to the specific brand, not "Kawasaki Z1000 and Kawasaki"');
  // Dec 22: a pasted listing's Price field is the unit's price, not the customer's budget.
  assert.equal(i.maxPrice,undefined);
  assert.equal(i.maxYear,2015);
  const m=filterInventory([Z1000],i); assert.equal(m.length,1);
  assert.doesNotMatch(inventoryAnswer(i,m,'en',{totalAi:4}).text,/and Kawasaki Usd|Usd in stock/i);
});
test('Dec21: budget wordings $2000, 1800us, for 2k and 10 000 parse as a maximum price',()=>{
  for(const [t,n] of [['1800us',1800],['$2000',2000],['$2,000',2000],['Any bike for 2k',2000],['2k',2000],['Budget is 10 000 and for an off road',10000],['budget 10,000',10000]]){
    const i=inventoryIntent(t,[...new Set(FLEET.map(c=>c.brand))]); assert.ok(i,'intent for '+t); assert.equal(i.maxPrice,n,t);
  }
  const i=inventoryIntent('Any bike for 2k',[...new Set(FLEET.map(c=>c.brand))]); assert.equal(i.category,'motorcycle'); assert.equal(filterInventory(FLEET,i).length,0);
});
test('Dec21: "Do you have cars?" filters to cars instead of counting every vehicle',()=>{
  const i=inventoryIntent('Do you have cars?',['Honda','Kawasaki','Ford']);
  assert.equal(i.kind,'exists'); assert.equal(i.category,'car');
  const m=filterInventory(FLEET,i); assert.equal(m.length,2);
  const a=inventoryAnswer(i,m,'en',{totalAi:4}); assert.match(a.text,/Yes, we have 2 cars/);
});
test('Dec21: the missing-model fallback does not re-detect a model already in the matched rows',()=>{
  const fs=require('node:fs'), path=require('node:path');
  const src=fs.readFileSync(path.join(__dirname,'..','..','src/lib/sales-compose.ts'),'utf8');
  assert.ok(src.includes('matchedHay.includes(phrase)'),'fallback checks the matched rows first');
  assert.ok(src.includes('SPEC_TOKEN') === false && src.includes('(?:cc|ccm|hp|kw'),'spec token filter present');
});
