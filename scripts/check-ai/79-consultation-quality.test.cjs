const test=require('node:test'),assert=require('node:assert/strict'),load=require('./lib.cjs');
const db=load('db.js'),control=load('agent-control.js'),catalog=load('ai-catalog.js'),state=load('conversation-state.js');
const oversight=load('turn-oversight.js'), conf=load('ai-rules/consultation.js');
process.env.DEEPSEEK_API_KEY=process.env.DEEPSEEK_API_KEY||'offline-test';

test('confidence gate: straightforward verified draft is direct; deterministic issue consults',()=>{
 assert.equal(conf.assessConsultation({issues:[],hasDraft:true,words:'How much is the Ninja 400?'}).consult,false);
 assert.ok(conf.assessConsultation({issues:[],hasDraft:true,words:'How much is the Ninja 400?'}).confidence>=70);
 assert.equal(conf.assessConsultation({issues:['vehicle_year_mismatch'],hasDraft:true,words:'2013 Ninja 400?'}).consult,true);
 assert.equal(conf.assessConsultation({issues:[],needsStaff:'unverified amount',hasDraft:true}).consult,true);
 assert.equal(conf.assessConsultation({issues:[],hasDraft:false}).consult,true);
 assert.equal(conf.usableConsultantReply('x'.repeat(2000)),'');
});

function wire(t,{compose,reply,reserve=true}={}){
 let saved=null,due=0,latest=9; const seq=[];let corrections=0,consultlogs=0;const contexts=[];
 t.mock.method(db,'db',()=>({execute:async(sql,args)=>{
   if(sql.includes('REPLACE INTO sales_turn_reviews'))saved={fingerprint:args[2],draft:args[3],work_result:args[4],supervisor_result:args[5]};
   if(sql.includes('INSERT INTO sales_corrections'))corrections++;
   if(sql.includes('INSERT INTO sales_consultations'))consultlogs++;
   return [{affectedRows:1}];
 }}));
 t.mock.method(db,'one',async(sql,args)=>{
   if(sql.includes('s.pending_generation'))return {pending_generation:'g',due,latest,replied:0,lock_token:'L'};
   if(sql.includes('sales_turn_reviews'))return saved;
   if(sql.includes('cu.country'))return {customer_id:1,country:'Kenya',preferred_language:'en'};
   if(sql.includes('SELECT COUNT(*) n FROM sales_corrections'))return {n:0};
   return null;
 });
 t.mock.method(catalog,'loadAiCars',async()=>[{id:5,stock_no:'A559',model_year:2021,brand:'Kawasaki',model:'Ninja 400',price_usd:3594,category:'motorcycle',exact_photo_count:3}]);
 t.mock.method(catalog,'aiCarById',async()=>null);
 t.mock.method(state,'getState',async()=>({slots:{destination:'Kenya',budget_usd:4000},current_vehicle_id:5}));
 t.mock.method(state,'markSupervisorWaitingForStaff',async()=>{});
 t.mock.method(load('conversations.js'),'history',async()=>[]);
 t.mock.method(load('ad-campaigns.js'),'recentActiveAdContext',async()=>[]);
 t.mock.method(load('agent-events.js'),'agentEvent',async()=>1);
 t.mock.method(control,'activeAgentGuidance',async()=>[]);t.mock.method(control,'customerWorkGuidance',async()=>'');
 t.mock.method(control,'workPolicy',async()=>({work_daily_cap:2,supervisor_daily_cap:2}));
 t.mock.method(control,'enabled',async()=>true);
 t.mock.method(load('automatic-supervision.js'),'reserveReview',async(role)=>{seq.push(role);return reserve;});
 t.mock.method(load('automation-pause.js'),'isAutomationPaused',async()=>false);
 t.mock.method(load('business-policy.js'),'getBusinessPolicy',async()=>load('business-policy.js').DEFAULT_POLICY);
 t.mock.method(load('sales-compose.js'),'composeReply',compose||(async()=>({lang:'en',vehicleId:5,text:'The 2021 Kawasaki Ninja 400 is $3,594.'})));
 t.mock.method(load('agents/model.js'),'callAgentJson',async({context})=>{contexts.push(context);return reply?await reply(context,contexts.length):{decision:'pass',reason:'ok'};});
 return {seq,contexts,get corrections(){return corrections},get consultlogs(){return consultlogs},get saved(){return saved}};
}

test('clean verified Sales answer needs no Work or Supervisor model call',async t=>{
 const w=wire(t,{compose:async()=>({lang:'en',vehicleId:5,text:'The 2021 Kawasaki Ninja 400 is $3,594. Would you like the photos?'})});
 const input={conversationId:1,burst:[{id:9,body:'How much?',message_type:'text'}],words:'How much?'};
 const d=await oversight.reviewedReply(input,true,'g');
 assert.match(d.text,/3,594/); assert.deepEqual(w.seq,[]); assert.equal(w.contexts.length,0); assert.equal(w.corrections,0);
});

test('low-confidence turn consults Work with structured context; Work resolves without Supervisor loop',async t=>{
 const w=wire(t,{compose:async()=>({lang:'en',vehicleId:5,text:'The 2021 Kawasaki Ninja 400 is $3,594.'}),
  reply:async(context)=>context.work?{decision:'pass',reason:'no change'}:{decision:'revise',reason:'wrong requested year',reply:'That exact 2013 unit is not listed. Would you like other Kawasaki Ninja 400 options?',facts:['only 2021 Ninja 400 is listed'],evidence:['A559'],needs_supervisor:false}});
 const input={conversationId:1,burst:[{id:9,body:'Do you have a 2013 Kawasaki Ninja 400?',message_type:'text'}],words:'Do you have a 2013 Kawasaki Ninja 400?'};
 const d=await oversight.reviewedReply(input,true,'g');
 assert.deepEqual(w.seq,['work'],'routine correction stays with Work; does not auto-call Supervisor');
 assert.match(d.text,/not listed/i); assert.equal(w.contexts.length,1); assert.equal(w.contexts[0].work,undefined);
 for(const k of ['conversation_id','customer_id','latest_inbound_id','generation','customer_question','previous_messages','language','country','destination','budget','current_vehicle','relevant_inventory','advertisement_context','sales_draft','uncertainty','business_policy','information_already_checked','required_decision']) assert.ok(k in w.contexts[0],k);
 assert.equal(w.contexts[0].latest_inbound_id,9); assert.equal(w.contexts[0].generation,'g'); assert.ok(w.contexts[0].uncertainty.reasons.length);
 assert.ok(w.corrections>=1);
});

test('Work escalates to Supervisor; Supervisor revision is revalidated before acceptance',async t=>{
 const w=wire(t,{compose:async()=>({lang:'en',vehicleId:5,text:'The 2021 Kawasaki Ninja 400 is $3,594.'}),
  reply:async(context)=>context.work?{decision:'revise',reason:'supervisor resolved uncertainty',reply:'That exact 2013 unit is not listed. Would you like other Kawasaki Ninja 400 options?'}:{decision:'hold',reason:'conflicts with year evidence',needs_supervisor:true}});
 const input={conversationId:1,burst:[{id:9,body:'Do you have a 2013 Kawasaki Ninja 400?',message_type:'text'}],words:'Do you have a 2013 Kawasaki Ninja 400?'};
 const d=await oversight.reviewedReply(input,true,'g');
 assert.deepEqual(w.seq,['work','supervisor']); assert.match(d.text,/not listed/i); assert.ok(w.contexts[1].work);
});

test('unavailable review capacity leaves a clear block instead of crashing or sending unverified',async t=>{
 const w=wire(t,{reserve:false,compose:async()=>({lang:'en',vehicleId:5,text:'The 2021 Kawasaki Ninja 400 is $3,594.'})});
 const input={conversationId:1,burst:[{id:9,body:'Do you have a 2013 Kawasaki Ninja 400?',message_type:'text'}],words:'Do you have a 2013 Kawasaki Ninja 400?'};
 const d=await oversight.reviewedReply(input,true,'g');
 assert.equal(w.contexts.length,0); assert.ok(d.reviewBlock); assert.deepEqual(w.seq,['work','supervisor']);
});

test('automatic correction stops after two attempts per customer message generation',async t=>{
 let calls=0;
 const w=wire(t,{compose:async()=>({lang:'en',vehicleId:5,text:'The 2021 Kawasaki Ninja 400 is $3,594.'}),
  reply:async()=>{calls++;return {decision:'revise',reason:'still wrong year',reply:'The 2020 Kawasaki Ninja 400 is $3,594.'};}});
 const input={conversationId:1,burst:[{id:9,body:'Do you have a 2013 Kawasaki Ninja 400?',message_type:'text'}],words:'Do you have a 2013 Kawasaki Ninja 400?'};
 const d=await oversight.reviewedReply(input,true,'g');
 assert.equal(calls,3,'two Work attempts then one Supervisor check'); assert.equal(w.corrections,2); assert.ok(d.reviewBlock);
});

test('prior final offer combined with a separate shipping estimate is not a price mismatch',()=>{
 const tr=load('ai-rules/turn-review.js'),bp=load('business-policy.js');
 const car={id:116774,stock_no:'A559',model_year:2021,brand:'Kawasaki',model:'Ninja 400',price_usd:3594,category:'motorcycle',exact_photo_count:3};
 const words='With shipping is all much';
 const text='The bike is $3,494 and shipping to South Sudan is only an estimate of about $300–$500 until our team confirms the exact cost. Do you already have a shipping company you trust, or would you like our help arranging it?';
 const r=tr.inspectTurn({lang:'en',vehicleId:116774,text},words,[car],116774,bp.DEFAULT_POLICY,3494);
 assert.deepEqual(r.issues,[]); assert.equal(r.finalOffer,3494);
});

test('estimate total derived from prior final price plus shipping range is not a price mismatch',()=>{
 const tr=load('ai-rules/turn-review.js'),bp=load('business-policy.js');
 const car={id:116774,stock_no:'A559',model_year:2021,brand:'Kawasaki',model:'Ninja 400',price_usd:3594,category:'motorcycle',exact_photo_count:3};
 const words='All is how much with shipping';
 const text='Sorry for the back and forth on this. The bike is $3,494 as the last price, and motorcycle shipping to South Sudan is only an estimate of around $300–$500 until our team confirms the exact cost — so roughly $3,800–$4,000 in total for now. Do you already have a shipping company you trust, or would you like our team to arrange the shipping quote for you?';
 const r=tr.inspectTurn({lang:'en',vehicleId:116774,text},words,[car],116774,bp.DEFAULT_POLICY,3494);
 assert.deepEqual(r.issues,[]); assert.equal(r.finalOffer,3494);
});

test('stock code resolves a multi-option list where another unit shares its short title',()=>{
 const tr=load('ai-rules/turn-review.js'),bp=load('business-policy.js');
 const cars=[{id:116774,stock_no:'A559',model_year:2021,brand:'Kawasaki',model:'Ninja 400',trim_name:null,price_usd:3594,category:'motorcycle'},{id:116748,stock_no:'A533',model_year:2021,brand:'Kawasaki',model:'Z400',trim_name:'400cc',price_usd:2938,category:'motorcycle'},{id:116768,stock_no:'A553',model_year:2015,brand:'Yamaha',model:'MT-09',trim_name:'847cc',price_usd:4500,category:'motorcycle'},{id:7629,stock_no:'A323',model_year:2015,brand:'Yamaha',model:'MT-09',trim_name:null,price_usd:4539,category:'motorcycle'},{id:116771,stock_no:'A556',model_year:2008,brand:'Yamaha',model:'R1',trim_name:null,price_usd:3238,category:'motorcycle'}];
 const text='We have both Yamaha and Kawasaki bikes in stock. Here are a few good ones:\n\n- 2021 Kawasaki Ninja 400 — $3,594 (A559)\n- 2021 Kawasaki Z400 — $2,938 (A533)\n- 2015 Yamaha MT-09 — $4,500 (A553)\n- 2008 Yamaha R1 — $3,238 (A556)\n\nWhich one do you like?';
 const r=tr.inspectTurn({lang:'en',text,vehicleId:116774},'Yamaha or Kawasaki',cars,116774,bp.DEFAULT_POLICY);
 assert.deepEqual(r.issues,[]); assert.equal(r.ids.length,4);
});

test('Spanish two-vehicle ad with stock codes validates without false ambiguous/unbound issues',()=>{
 const tr=load('ai-rules/turn-review.js'),bp=load('business-policy.js');
 const cars=[{id:116774,stock_no:'A559',model_year:2021,brand:'Kawasaki',model:'Ninja 400',trim_name:null,price_usd:3594,category:'motorcycle'},{id:116773,stock_no:'A558',model_year:2018,brand:'BMW',model:'X1',trim_name:'xDrive20Li Zunxiang Edition',price_usd:11606,category:'car'}];
 const words='¡Hola! Me gustaría conseguir más información sobre esto.';
 const text='¡Hola! Gracias por escribirnos desde nuestro anuncio. Tenemos dos vehículos destacados: la Kawasaki Ninja 400 2021 a $3,594 (A559) y el BMW X1 xDrive20Li 2018 a $11,606 (A558).\n\n¿Cuál de los dos te gustaría conocer mejor?';
 const r=tr.inspectTurn({lang:'es',text},words,cars,0,bp.DEFAULT_POLICY);
 assert.deepEqual(r.issues,[]); assert.deepEqual(r.ids.sort(),[116773,116774]);
});

test('stored budget amount cited in a reply is not an unbound price',()=>{
 const tr=load('ai-rules/turn-review.js'),bp=load('business-policy.js');
 const cars=[{id:114783,stock_no:'A518',model_year:2014,brand:'Toyota',model:'Land Cruiser',trim_name:'VX-R',price_usd:5469,category:'car'},{id:116773,stock_no:'A558',model_year:2018,brand:'BMW',model:'X1',trim_name:'xDrive20Li Zunxiang Edition',price_usd:11606,category:'car'},{id:21743,stock_no:'A478',model_year:2023,brand:'Haval',model:'Raptor Hi4',trim_name:null,price_usd:20000,category:'car'}];
 const words="I don't know the model you have";
 const reply="No problem, Prince. We don't have a VW Golf or Tiguan listed right now. Within your $3,594 budget, the closest option we have is the 2014 Toyota Land Cruiser VX-R at $5,469 — slightly above your budget. Would you like details on that one, or should we look at sourcing a right-hand drive Tiguan for you?";
 const issues=tr.inspectTurn({lang:'en',text:reply},words,cars,0,bp.DEFAULT_POLICY,0,3594).issues; assert.deepEqual(issues,[]);
});
