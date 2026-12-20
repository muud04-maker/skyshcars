// Live failure 2026-12-20: Dr Mohamud sent a 2013 Yamaha R6 (600cc, $4,188) with photos.
// Sales replied with 2014/2012/2007 R6s; then to 'this motorcycle i just send you' listed 48 bikes.
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const load=require('./lib.cjs');
const rules=load('automatic-supervision-rules');const pick=load('ai-rules/photo-pick');const intent=load('ai-rules/inventory-intent');
const root=path.join(__dirname,'..','..');const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
const CUSTOMER='Motorcycle 🏍️🏍️🏍️\nYamaha R6 2013 600cc\n· Price: $4,188 USD';
const WRONG='Yes, we have 3 Yamaha R6 vehicles available. I can show you the newest ones.\n- 2014 Yamaha R6 - $3,650 (862)\n- 2012 Yamaha R6 - $4,061 (867)\n- 2007 Yamaha R6 - $3,152 (866)\nTell me your budget or preferred brand and I will narrow it down.';
const FIXED='We do not currently have a 2013 Yamaha R6 listed. Available R6 alternatives are: 2014 Yamaha R6 - $3,650 (862); 2012 Yamaha R6 - $4,061 (867); 2007 Yamaha R6 - $3,152 (866). Would you consider one of these different years?';
test('real Dr Mohamud wrong-year reply is detected and creates an immediate correction signal',()=>{
  const m=rules.detectRequestedYearMismatch(CUSTOMER,WRONG);assert.ok(m);assert.deepEqual(m.requested_years,[2013]);assert.ok(!m.mentioned_years.includes(2013));
  const s=rules.classifyAgentEvent('vehicle_year_mismatch','failed',m);assert.equal(s.issue,'incorrect_vehicle_information');assert.equal(s.immediateCorrection,true);
  const c=rules.customerCorrectionForSignal(s,{event_id:1,conversation_id:4,customer_id:4,details:m});assert.match(c.body,/2013/);assert.match(c.body,/different model year/);
});
test('corrected reply that acknowledges 2013 is not flagged',()=>{assert.equal(rules.detectRequestedYearMismatch(CUSTOMER,FIXED),null);});
test('back-reference text resolves to the previous Yamaha R6 listing instead of a 48-bike category list',()=>{
  const inv=intent.inventoryIntent(CUSTOMER,[]);assert.equal(inv.kind,'brand');assert.equal(String(inv.brand).toLowerCase(),'yamaha');
  const units=[{id:1,brand:'Yamaha',model:'R6',model_year:2014},{id:2,brand:'Yamaha',model:'R6',model_year:2012},{id:3,brand:'Yamaha',model:'R6',model_year:2007}];
  assert.equal(pick.narrowToNamedModel(units,CUSTOMER).length,3);
  assert.ok(pick.yearsIn(CUSTOMER).includes(2013));
  const src=read('src/lib/sales-compose.ts');assert.match(src,/justSentRef/);assert.match(src,/invText = recent/);assert.match(src,/exactYear\.length/);assert.match(src,/There is NO \$\{wanted\} \$\{title\} in the available AI catalog/);
  assert.doesNotMatch(src,/matched = narrowByYear\(modelUnits/);
});
test('year-mismatch event is emitted from the real outbound store path',()=>{
  const s=read('src/lib/sales-engine.ts');assert.match(s,/detectRequestedYearMismatch/);assert.match(s,/vehicle_year_mismatch/);assert.match(s,/lastCustomer\?\.body/);
});


test('XR-V request is not polluted by a legacy Honda whose model string contains a year',()=>{
  const units=[{brand:'Honda',model:'XR-V',model_year:2020},{brand:'Honda',model:'Honda XR-V',model_year:2016},{brand:'Honda',model:'XR-V',model_year:2020},{brand:'Honda NM4-2 2015',model:'Honda NM4-2 2015',model_year:2015},{brand:'Honda',model:'Breeze',model_year:2022}];
  const got=pick.narrowToNamedModel(units,'Honda XR-V 2020 1.5L Automatic Comfort Edition petrol');
  assert.ok(got.every((v)=>String(v.model).includes('XR-V'))); assert.equal(got.length,3);
});
