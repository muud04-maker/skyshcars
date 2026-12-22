const test=require('node:test'),assert=require('node:assert/strict'),load=require('./lib.cjs');
const db=load('db.js'),control=load('agent-control.js'),catalog=load('ai-catalog.js'),state=load('conversation-state.js');
const oversight=load('turn-oversight.js');
test('deterministic correction avoids unnecessary consultation; draft reused only for matching evidence; invalidated on price change',async t=>{
 const old=process.env.DEEPSEEK_API_KEY;process.env.DEEPSEEK_API_KEY='offline-test';
 t.after(()=>{if(old===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=old});
 const mock=(m,name,fn)=>t.mock.method(m,name,fn);
 const car={id:5,stock_no:'A559',model_year:2021,brand:'Kawasaki',model:'Ninja 400',price_usd:3594,category:'motorcycle',exact_photo_count:3};
 let saved,compositions=0,latest=9,due=0,hold=false;const sequence=[];
 mock(db,'db',()=>({execute:async(sql,args)=>{
  if(sql.includes('REPLACE INTO sales_turn_reviews'))saved={fingerprint:args[2],draft:args[3],work_result:args[4],supervisor_result:args[5]};
  return [{affectedRows:1}];
 }}));
 mock(db,'one',async sql=>sql.includes('s.pending_generation')?{pending_generation:'g',due,latest,replied:0,lock_token:'L'}:sql.includes('sales_turn_reviews')?saved:null);
 mock(catalog,'loadAiCars',async()=>[car]);mock(catalog,'aiCarById',async()=>car);
 mock(state,'getState',async()=>({slots:{},current_vehicle_id:5}));
 mock(state,'markSupervisorWaitingForStaff',async()=>{hold=true});
 mock(load('conversations.js'),'history',async()=>[]);
 mock(load('ad-campaigns.js'),'recentActiveAdContext',async()=>[]);
 mock(load('agent-events.js'),'agentEvent',async()=>1);
 mock(control,'activeAgentGuidance',async()=>[]);mock(control,'customerWorkGuidance',async()=>'');
 mock(control,'workPolicy',async()=>({work_daily_cap:2,supervisor_daily_cap:2}));
 mock(control,'enabled',async()=>true);
 mock(load('automatic-supervision.js'),'reserveReview',async(role)=>{sequence.push(role);return true});
 mock(load('automation-pause.js'),'isAutomationPaused',async()=>false);
 mock(load('business-policy.js'),'getBusinessPolicy',async()=>load('business-policy.js').DEFAULT_POLICY);
 mock(load('sales-compose.js'),'composeReply',async()=>{compositions++;return {lang:'en',vehicleId:5,text:'The Ninja 400 costs $11,606.'}});
 mock(load('agents/model.js'),'callAgentJson',async({context})=>context.work?{decision:'pass'}:{decision:'revise',reply:'The Ninja 400 is $3,594. Would you like photos?'});
 const input={conversationId:1,burst:[{id:9,body:'How much?',message_type:'text'}],words:'How much?'};
 const draft=await oversight.reviewedReply(input,true,'g');
 assert.deepEqual(sequence,[]);assert.match(draft.text,/3,594/, 'deterministic shortPrice repair handles a clean price correction without a model call');
 assert.equal(await oversight.validTurn(1,9,'g','L'),false);
 due=1;
 assert.equal(await oversight.validTurn(1,9,'g','L'),true);
 assert.equal(await oversight.validTurn(1,9,'new','L'),false);
 assert.equal((await oversight.reviewedReply(input,false,'g')).text,draft.text);assert.equal(compositions,1);
 car.price_usd=3700;
 assert.match((await oversight.reviewedReply(input,false,'g')).text,/3,700/);assert.equal(compositions,2);
 latest=10;assert.equal(await oversight.validTurn(1,9,'g','L'),false);assert.equal(hold,false);
});
test('three independent customers can progress without clearing a newer generation',async t=>{
 const queue=load('ai-queue-worker.js'),engine=load('sales-engine.js');
 const generations=['a','b','c'];let concurrent=0,peak=0;
 t.mock.method(load('automation-pause.js'),'isAutomationPaused',async()=>false);
 t.mock.method(db,'rows',async()=>generations.map((g,i)=>({conversation_id:i+1,mode:'ai',last_inbound:4,pending_generation:g})));
 t.mock.method(db,'db',()=>({execute:async(sql,args)=>{
  assert.ok(sql.includes('pending_generation <=> ?'));
  const i=args[4]-1;if(generations[i]===args[5])generations[i]=null;return [{affectedRows:1}];
 }}));
 t.mock.method(engine,'runReplyEngine',async(id,opts)=>{
  concurrent++;peak=Math.max(peak,concurrent);await new Promise(r=>setTimeout(r,10));concurrent--;
  if(id===1)generations[0]='next';
  return {status:'sent'};
 });
 await queue.processDueAiReplies();assert.equal(peak,3);assert.deepEqual(generations,['next',null,null]);
});
