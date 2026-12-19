// V2 work-agent planning, consent and supervisor rules.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const B=require('./lib.cjs');
const {eligibility,nextContactMs,workContactBlock,AUTO_COACH_RULES,coachingEvidence,recommendCustomerAction}=B('agent-control-rules.js');
const now=1800000000000;
const base={optedIn:true,optedOut:false,active:true,validNumber:true,lastActivityMs:now-3*86400000,nowMs:now,answered:true,staffHold:false,reviewCompleted:true,kind:'followup'};
test('preparation before seven days allowed, dispatch not allowed',()=>{
  assert.equal(eligibility({...base,planning:true}),null);
  assert.match(eligibility(base),/Seven/);
  assert.equal(nextContactMs(base.lastActivityMs),now+4*86400000);
  assert.equal(nextContactMs(NaN),null);
});
test('planning cannot bypass opt-out or staff hold',()=>{
  assert.match(eligibility({...base,planning:true,optedOut:true}),/consent/);
  assert.match(eligibility({...base,planning:true,staffHold:true}),/staff/);
});
test('pause and exclusion block work contact but active has no block',()=>{
  assert.match(workContactBlock('paused'),/paused/);
  assert.match(workContactBlock('excluded'),/excluded/);
  assert.equal(workContactBlock('active'),null);
});
test('verified coaching accepts only positive numeric database evidence',()=>{
  for(const x of [0,null,undefined,NaN,Infinity,-1,'4'])assert.equal(coachingEvidence(x),false);
  assert.equal(coachingEvidence(1),true);
  assert.equal(new Set(AUTO_COACH_RULES.map(x=>x.code)).size,AUTO_COACH_RULES.length);
});
test('customer plans respect stage and restrictions',()=>{
  assert.match(recommendCustomerAction({stage:'completed',blocked:'opted out',due:true,hasInterest:true}),/Do not send/);
  assert.match(recommendCustomerAction({stage:'completed',blocked:null,due:true,hasInterest:false}),/honest feedback/);
  assert.match(recommendCustomerAction({stage:'shipment_active',blocked:null,due:true,hasInterest:false}),/Staff/);
});
const read=p=>fs.readFileSync(path.join(__dirname,'../..',p),'utf8');
test('queue sorts by next due date, returns one WhatsApp conversation per customer, includes excluded filter',()=>{
  const s=read('src/lib/agent-control.ts');
  assert.match(s,/next_contact_ms ASC,customer_id ASC/);
  assert.match(s,/c2.customer_id=c.customer_id AND c2.channel='whatsapp'/);
  assert.match(s,/work_contact_state='excluded'/);
});
test('scheduled sending is opt-in, limited to scheduled rows, supervisor enabled and holds block claims',()=>{
  const s=read('src/lib/agent-control.ts');
  assert.match(s,/auto_dispatch BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(s,/WHERE f.status='scheduled'/);
  assert.match(s,/p.supervisor_hold=0 AND wa.enabled=1/);
  assert.match(s,/su.agent='supervisor' AND su.enabled=1/);
  assert.match(s,/ORDER BY c.last_message_at ASC,f.id LIMIT 5/);
});
test('automatic knowledge is restricted to approved current version, scoped staff plan is not global',()=>{
  const s=read('src/lib/agent-control.ts');
  assert.match(s,/k.version=l.version AND k.active=1 AND k.status='approved'/);
  assert.match(s,/l.state='active' AND p.auto_coaching=1 AND p.supervisor_hold=0/);
  assert.match(s,/wc.customer_id=c.customer_id/);
  assert.match(read('src/lib/ai.ts'),/customerWorkGuidance\(Number\(conversationId\)\)/);
});
