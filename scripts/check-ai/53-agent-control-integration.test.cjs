// Fully mocked database/Meta; no live tokens, network or real customer data.
// V2 agent-control database/Meta integration tests.
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const load=require('./lib.cjs');
const db=load('db.js'), state=load('conversation-state.js'), conv=load('conversations.js');
const axios=require('axios');
const agent=load('agent-control.js');
test('database-mocked send rechecks consent, approves once, stores acceptance, and never retries ambiguous send',async()=>{
  let on=true,consent=true,sent=0,stored=0,simulateTimeout=false,policy={auto_coaching:1,auto_dispatch:0,supervisor_hold:0};
  const now=Date.now();
  const c={conversation_id:1,customer_id:1,external_user_id:'19999999999',mode:'ai',archived_at:null,marketing_opt_in:1,marketing_opt_in_at:'2026-01-01',marketing_opt_out_at:null,needs_staff:0,live_pause:0,now_ms:now,last_activity_ms:now-8*86400000,anchor_id:10,last_answer:11,review_completed:0};
  const f={id:1,conversation_id:1,customer_id:1,recipient:'19999999999',anchor_id:10,kind:'followup',status:'draft'};
  const env={WORK_AGENT_FOLLOWUP_TEMPLATE_NAME:'test_followup',WORK_AGENT_FOLLOWUP_TEMPLATE_LANGUAGE:'en_US',WORK_AGENT_FOLLOWUP_TEMPLATE_BODY:'Can we still help?',WHATSAPP_ACCESS_TOKEN:'FAKE_TEST_ONLY',WHATSAPP_PHONE_NUMBER_ID:'12345'};
  for(const [key,value] of Object.entries(env))process.env[key]=value;
  db.one=async(sql,args)=>{
    if(sql.includes('FROM agent_control_settings'))return {enabled:on?1:0};
    if(sql.includes('FROM agent_work_policy'))return policy;
    if(sql.includes('FROM conversations c JOIN customers'))return {...c,marketing_opt_in:consent?1:0};
    if(sql.includes('WHERE recipient=? AND id<>?'))return null;
    if(sql.includes("status='draft'"))return f.status==='draft'?{...f}:null;
    if(sql.includes("status='approved'"))return f.status==='approved'?{...f}:null;
    if(sql.includes("status='scheduled'"))return f.status==='scheduled'?{...f}:null;
    throw new Error('Unexpected read: '+sql);
  };
  db.rows=async()=>[];
  db.db=()=>({execute:async(sql,args=[])=>{
    if(sql.includes("SET status='approved'")||sql.includes("SET status='scheduled'")){
      if(f.status!=='draft')return [{affectedRows:0}];
      Object.assign(f,{status:sql.includes("SET status='scheduled'")?'scheduled':'approved',template_name:args[0],template_language:args[1],template_body:args[2],template_hash:args[3],approved_by:args[4]});
    }else if(sql.includes("SET f.status='sending'")){
      if(!['approved','scheduled'].includes(f.status))return [{affectedRows:0}];f.status='sending';
    }else if(sql.includes("SET status='accepted'")){f.status='accepted';f.external_id=args[0];}
    else if(sql.includes("SET status='blocked'")){f.status='blocked';}
    else if(sql.includes('SET status=?,detail=?')){f.status=args[0];}
    return [{affectedRows:1,insertId:1}];
  }});
  state.tryLock=async()=> 'fake-lock';
  state.unlock=async()=>{};
  conv.outbound=async()=>{stored++};
  axios.post=async(url,body)=>{sent++;assert.equal(body.type,'template');assert.equal(body.to,'19999999999');if(simulateTimeout)throw new Error('simulated network timeout');return {data:{messages:[{id:'fake-meta-id'}]}};};
  on=false;
  await assert.rejects(agent.approveFollowup(1,'test-owner'),/disabled/);
  on=true;
  await agent.approveFollowup(1,'test-owner');
  assert.equal(f.status,'approved');
  assert.equal(sent,0);
  consent=false;
  await assert.rejects(agent.sendApprovedFollowup(1,'test-owner'),/consent/);
  assert.equal(sent,0);
  assert.equal(f.status,'blocked');
  consent=true;f.status='draft';
  c.last_activity_ms=now-3*86400000;
  await agent.approveFollowup(1,'test-owner');
  assert.equal(f.status,'approved');
  await assert.rejects(agent.sendApprovedFollowup(1,'test-owner'),/Seven full days/);
  assert.equal(f.status,'approved');assert.equal(sent,0);
  c.last_activity_ms=now-8*86400000;c.work_contact_state='paused';
  await assert.rejects(agent.sendApprovedFollowup(1,'test-owner'),/paused/);assert.equal(sent,0);
  c.work_contact_state='active';f.status='draft';
  await assert.rejects(agent.approveFollowup(1,'test-owner',true),/scheduled sending/);
  policy.auto_dispatch=1;
  await agent.approveFollowup(1,'test-owner',true);
  assert.equal(f.status,'scheduled');assert.equal(sent,0);
  policy.supervisor_hold=1;
  await assert.rejects(agent.sendApprovedFollowup(1,'test-owner',true),/Supervisor/);assert.equal(sent,0);
  policy.supervisor_hold=0;policy.auto_dispatch=0;f.status='draft';
  await agent.approveFollowup(1,'test-owner');
  process.env.WORK_AGENT_FOLLOWUP_TEMPLATE_BODY='Modified body';
  await assert.rejects(agent.sendApprovedFollowup(1,'test-owner'),/template changed/);
  assert.equal(sent,0);
  process.env.WORK_AGENT_FOLLOWUP_TEMPLATE_BODY=env.WORK_AGENT_FOLLOWUP_TEMPLATE_BODY;f.status='draft';
  await agent.approveFollowup(1,'test-owner');
  await agent.sendApprovedFollowup(1,'test-owner');
  assert.equal(f.status,'accepted');assert.equal(sent,1);assert.equal(stored,1);
  await assert.rejects(agent.sendApprovedFollowup(1,'test-owner'),/not found/);
  assert.equal(sent,1);
  f.status='draft';simulateTimeout=true;
  await agent.approveFollowup(1,'test-owner');
  await assert.rejects(agent.sendApprovedFollowup(1,'test-owner'),/did not confirm/);
  assert.equal(f.status,'uncertain');assert.equal(sent,2);
  await assert.rejects(agent.sendApprovedFollowup(1,'test-owner'),/not found/);
  assert.equal(sent,2);
  simulateTimeout=false;policy.auto_dispatch=1;f.status='draft';
  await agent.approveFollowup(1,'test-owner',true);
  assert.equal(f.status,'scheduled');
  await agent.sendApprovedFollowup(1,'scheduled-work-agent',true);
  assert.equal(f.status,'accepted');assert.equal(sent,3);assert.equal(stored,2);
  for(const key of Object.keys(env))delete process.env[key];
});
