// V2 automatic verified coaching integration.
const test=require('node:test'),assert=require('node:assert/strict');
const load=require('./lib.cjs'),db=load('db.js'),knowledge=load('knowledge.js'),agent=load('agent-control.js');
test('mocked verified coaching: automatic activation, approved knowledge linking, revocation, supervisor hold',async()=>{
  const policy={auto_coaching:1,auto_dispatch:0,supervisor_hold:0},coaching=new Map(),links=new Map();
  let work=true,supervisor=false,issue=false;
  knowledge.ensureAiKnowledgeSchema=async()=>{};
  db.one=async(sql,args=[])=>{
    if(sql.includes('FROM agent_work_policy'))return policy;
    if(sql.includes('FROM agent_control_settings'))return {enabled:(args[0]==='work'?work:supervisor)?1:0};
    if(sql.includes('FROM agent_control_followups'))return issue?{id:42}:null;
    if(sql.includes('FROM agent_work_coaching'))return coaching.get(args[0])||null;
    if(sql.includes('FROM agent_work_knowledge_links'))return links.get(args[0])||null;
    throw new Error('Unexpected read '+sql);
  };
  db.rows=async(sql)=>{
    if(sql.includes('FROM ai_knowledge WHERE active=1'))return [{id:7,version:2,content:'Verify the approved price.'}];
    if(sql.includes('FROM agent_work_knowledge_links l'))return supervisor&&!policy.supervisor_hold&&links.get(7)?.state==='active'?[{id:7,title:'Approved price',content:'Verify the approved price.',scope:'pricing',version:2,priority:5}]:[];
    return [];
  };
  db.db=()=>({execute:async(sql,args=[])=>{
    if(sql.includes('INSERT INTO agent_work_coaching(')){coaching.set(args[0],{body:args[1],evidence_value:args[3],state:'active'});}
    else if(sql.includes("UPDATE agent_work_coaching SET state='revoked'")){coaching.get(args[0]).state='revoked';}
    else if(sql.includes("UPDATE agent_work_coaching SET state='resolved'")){coaching.get(args[1]).state='resolved';}
    else if(sql.includes('INSERT INTO agent_work_knowledge_links(')){links.set(args[0],{version:args[1],state:'active'});}
    else if(sql.includes("UPDATE agent_work_knowledge_links SET state='revoked'")){links.get(args[0]).state='revoked';}
    else if(sql.includes('UPDATE agent_work_policy SET supervisor_hold=1'))policy.supervisor_hold=1;
    return [{affectedRows:1,insertId:1}];
  }});
  await agent.syncCoaching({availableWithoutPrice:2},'test');
  assert.equal(coaching.size,0);assert.equal(links.size,0);
  supervisor=true;
  const synced=await agent.syncCoaching({availableWithoutPrice:2,waitingChats:null},'test');
  assert.equal(synced.activated,1);assert.equal(synced.knowledgeSynced,1);
  assert.match(coaching.get('verify_price').body,/exact vehicle listing/);
  assert.equal(coaching.has('avoid_unanswered'),false);
  assert.equal((await agent.linkedWorkKnowledge('price')).length,1);
  await agent.revokeCoaching('verify_price','test');
  await agent.revokeWorkKnowledge(7,'test');
  await agent.syncCoaching({availableWithoutPrice:5},'test');
  assert.equal(coaching.get('verify_price').state,'revoked');
  assert.equal(links.get(7).state,'revoked');
  assert.equal((await agent.linkedWorkKnowledge('price')).length,0);
  issue=true;
  const result=await agent.syncCoaching({availableWithoutApprovedPhoto:4},'test');
  assert.equal(result.activated,0);
  assert.equal(policy.supervisor_hold,1);
  assert.equal(coaching.has('verify_photo'),false);
});
