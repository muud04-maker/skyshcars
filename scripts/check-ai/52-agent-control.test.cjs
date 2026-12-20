// V2 agent-control rules and authorization.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const B = require('./lib.cjs');
const { eligibility, individualNumber, optedOutText, isAgent } = B('agent-control-rules.js');
const now = 1800000000000;
const good = {optedIn:true,optedOut:false,active:true,validNumber:true,lastActivityMs:now-7*86400000,nowMs:now,answered:true,staffHold:false,reviewCompleted:true,kind:'followup'};
test('exactly seven days is eligible; one millisecond too soon is blocked',()=>{
  assert.equal(eligibility(good),null);
  assert.match(eligibility({...good,lastActivityMs:good.lastActivityMs+1}),/Seven/);
});
for(const [key,value,match] of [
  ['optedIn',false,/consent/],['optedOut',true,/consent/],['active',false,/staff/],
  ['validNumber',false,/number/],['answered',false,/waiting/],['staffHold',true,/staff/],
  ['lastActivityMs',NaN,/Seven/],
]) test('follow-up eligibility blocks '+key,()=>assert.match(eligibility({...good,[key]:value}),match));
test('review requires completed shipment; follow-up does not',()=>{
  assert.match(eligibility({...good,kind:'review',reviewCompleted:false}),/shipment/);
  assert.equal(eligibility({...good,reviewCompleted:false}),null);
});
test('rejects WhatsApp group identifiers and malformed recipients',()=>{
  assert.equal(individualNumber('123456789@g.us'),null);
  assert.equal(individualNumber('123-45-678'),null);
  assert.equal(individualNumber('0123456789'),null);
  assert.equal(individualNumber('+252612345678'),'252612345678');
});
test('recognizes explicit opt-outs and avoids ordinary messages',()=>{
  for(const text of ['STOP','unsubscribe','Do not contact me','退订','不要再发','désabonner']) assert.equal(optedOutText(text),true,text);
  for(const text of ['Hello','Can you show the motorcycle?','I will stop by','Stop by tomorrow','Cancel my order']) assert.equal(optedOutText(text),false,text);
});
test('only the three known agent identities are accepted',()=>{
  for(const r of ['sales','work','supervisor']) assert.equal(isAgent(r),true);
  assert.equal(isAgent('system'),false);
});
const root = path.join(__dirname,'../..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
test('agent dashboard is authenticated and changes are allowlisted',()=>{
  const s=read('src/app/api/admin/ai-agents/route.ts');
  assert.match(s,/session\?\.role === 'owner' \|\| session\?\.role === 'admin'/);
  assert.match(s,/Cross-origin request refused/);
  assert.match(s,/case 'send_followup'/);
});
test('work scan never dispatches; cron only dispatches explicitly scheduled records',()=>{
  const s=read('src/lib/agent-control.ts');
  const scan=s.slice(s.indexOf('export async function scanFollowups'),s.indexOf('export async function approveFollowup'));
  assert.doesNotMatch(scan,/axios\.post|sendApprovedFollowup/);
  assert.match(scan,/INSERT IGNORE/);
  const cron=read('src/app/api/cron/automation/route.ts');
  assert.match(cron,/dailyWorkScan/);
  assert.match(cron,/dispatchScheduledWork/);
  assert.doesNotMatch(cron,/sendApprovedFollowup/);
});
test('send is claimed atomically and uses static approved template',()=>{
  const s=read('src/lib/agent-control.ts');
  assert.match(s,/WHERE f.id=\? AND f.status=/);
  assert.match(s,/SET f.status='sending'/);
  assert.match(s,/t\.hash!==f\.template_hash/);
  assert.match(s,/status='accepted'/);
  assert.match(s,/type:'template'/);
  assert.match(s,/Unknown send outcome; do not retry/);
});
test('Work proposals stay pending while Supervisor directives activate immediately',()=>{
  const s=read('src/lib/agent-control.ts');
  assert.match(s,/const activeNow = activate \|\| source === 'supervisor'/);
  assert.match(s,/activeNow\?'active':'pending'/);
  assert.match(s,/WHERE target=\? AND status='active'/);
  assert.match(s,/agent === 'work' && on && !await enabled\('supervisor'\)/);
  assert.match(s,/agent === 'supervisor' && !on && await enabled\('work'\)/);
  assert.match(s,/export async function updateGuidance/);
  assert.match(s,/export async function escalateGuidance/);
  assert.match(read('src/lib/ai.ts'),/activeAgentGuidance\('sales',\{conversationId\}\)/);
});
