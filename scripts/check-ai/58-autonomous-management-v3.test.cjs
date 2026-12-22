const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const load=require('./lib.cjs');
const root=path.join(__dirname,'..','..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('TEST 1: repeated Sales AI answer is detected and creates an immediate customer-specific Work command',()=>{
  const r=load('automatic-supervision-rules.js');
  const signal=r.classifyAgentEvent('reply_repeat_guarded','needs_staff',{reason:'same answer'});
  assert.equal(signal.issue,'repeated_answer');assert.equal(signal.immediateCorrection,true);assert.equal(signal.priority,88);
  const draft=r.customerCorrectionForSignal(signal,{event_id:11,conversation_id:22,customer_id:33});
  assert.match(draft.body,/do not repeat the previous answer/i);
  assert.match(draft.body,/latest unanswered question/i);
  assert.ok(draft.expiresHours>0);
  const auto=read('src/lib/automatic-supervision.ts');
  assert.match(auto,/Automatic event #\$\{input\.eventId\}/);
  assert.match(auto,/scopeType: 'customer', customerId, conversationId/);
  assert.match(auto,/commandKey: `automatic-event:/);
  assert.match(read('src/lib/agent-events.ts'),/classifyAgentEvent\(eventType,status,details\)/);
});

test('TEST 2: incorrect stock price is detected from verified inventory and corrected without guessing',()=>{
  const r=load('automatic-supervision-rules.js');
  const mismatch=r.detectStockPriceContradiction('Stock SC01234 is available for $5,000.',{stock_no:'SC01234',price_usd:7000,brand:'Toyota',model:'Prado'});
  assert.equal(mismatch.stock_no,'SC01234');assert.equal(mismatch.expected_price_usd,7000);assert.deepEqual(mismatch.mentioned_prices,[5000]);
  assert.equal(r.detectStockPriceContradiction('Stock SC01234 is $7,000.',{stock_no:'SC01234',price_usd:7000}),null);
  assert.equal(r.detectStockPriceContradiction('A different vehicle is $5,000.',{stock_no:'SC01234',price_usd:7000}),null);
  const signal=r.classifyAgentEvent('price_mismatch','failed',mismatch);
  assert.equal(signal.issue,'incorrect_vehicle_information');
  const draft=r.customerCorrectionForSignal(signal,{customer_id:5,conversation_id:6,details:mismatch});
  assert.match(draft.body,/verified price is \$7,000/);
  assert.match(read('src/lib/sales-engine.ts'),/detectStockPriceContradiction/);
});

test('TEST 3: Supervisor authority overrides lower Work decisions and blocks incorrect price commands',()=>{
  const r=load('automatic-supervision-rules.js');
  assert.equal(r.canOverrideAuthority('supervisor','work'),true);
  assert.equal(r.canOverrideAuthority('work','supervisor'),false);
  assert.equal(r.canOverrideAuthority('human_administrator','supervisor'),true);
  const w=load('agent-workflow.js');
  assert.match(w.workDirectiveAllowed('Lower the vehicle price to match the wrong advertisement'),/price/);
  const supervisor=read('src/lib/agents/supervisor-agent.ts');
  assert.match(supervisor,/createGuidance\('supervisor'/);
  assert.match(supervisor,/status: 'human_required'/);
  const control=read('src/lib/agent-control.ts');
  assert.match(control,/canOverrideAuthority\(authority, previous\.authority_level\)/);
  assert.match(control,/status='superseded'/);
});

test('TEST 4: Supervisor command addressed to Work is executed as a real Work task and records its result',()=>{
  const auto=read('src/lib/automatic-supervision.ts');
  assert.match(auto,/target='work' AND status='active' AND execution_mode='task'/);
  assert.match(auto,/runAgent\('work'/);
  assert.match(auto,/analyzeWorkCustomer\(Number\(command\.customer_id\)/);
  assert.match(auto,/status='completed',execution_result=\?,verification_result=\?/);
  assert.match(read('src/lib/agents/supervisor-agent.ts'),/executionMode:target==='work'\?'task':'guidance'/);
  assert.match(read('src/app/api/cron/automation/route.ts'),/processAutomaticSupervision/);
});

test('TEST 5: Supervisor command to Sales is consumed with authority priority and customer scope',()=>{
  const control=read('src/lib/agent-control.ts');
  assert.match(control,/scope_type='global' OR \(scope_type='customer' AND customer_id=\?\) OR \(scope_type='conversation' AND conversation_id=\?\)/);
  assert.match(control,/CASE authority_level WHEN 'human_administrator' THEN 0 WHEN 'supervisor' THEN 1 WHEN 'work' THEN 2 ELSE 3 END/);
  assert.match(read('src/lib/ai.ts'),/activeAgentGuidance\('sales',\{conversationId\}\)/);
  assert.match(read('src/lib/turn-oversight.ts'),/markGuidanceApplied\(d.guidanceIds/);
});

test('TEST 6: sensitive or uncertain Supervisor cases are referred to Human instead of executed',()=>{
  const supervisor=read('src/lib/agents/supervisor-agent.ts');
  assert.match(supervisor,/financial, legal, consent/i);
  assert.match(supervisor,/decision: 'human'/);
  assert.match(supervisor,/status: 'human_required'/);
  assert.match(read('src/lib/agents/human-agent.ts'),/resolveHumanTask/);
  assert.match(read('src/app/admin/ai-agents/human/HumanAgentDashboard.tsx'),/Approve &amp; execute/);
});

test('TEST 7: follow-up preparation remains separate from seven-day, consent and template send gates',()=>{
  const control=read('src/lib/agent-control.ts');
  assert.match(control,/score>=75&&policy\.auto_approve_high&&await enabled\('supervisor'\)&&template\(kind\)/);
  assert.match(control,/Seven full days of inactivity required/);
  assert.match(control,/Configure an approved static Meta template first/);
  assert.match(control,/AND c\.last_message_at<=NOW\(\)-INTERVAL 7 DAY/);
  assert.match(control,/onCustomerNewMessage/);
  assert.match(control,/status='superseded'/);
  assert.match(read('src/lib/conversations.ts'),/onCustomerNewMessage/);
  assert.match(read('src/lib/website-chat.ts'),/onCustomerNewMessage/);
});

test('TEST 8: disabled agents cannot execute tasks and human takeover blocks competing Sales replies',()=>{
  assert.match(read('src/lib/agents/work-agent.ts'),/if \(!await enabled\('work'\)\) throw/);
  assert.match(read('src/lib/agents/supervisor-agent.ts'),/if \(!await enabled\('supervisor'\)\) throw/);
  assert.match(read('src/lib/ai-rules/engine-core.ts'),/if \(!\['ai', 'both'\]\.includes\(String\(fresh\?\.mode/);
  assert.match(read('src/lib/agent-control.ts'),/scope_type='conversation' AND conversation_id=\?/);
});

test('TEST 9: command keys, supervision lock and lifecycle history make restart execution idempotent',()=>{
  const control=read('src/lib/agent-control.ts');
  assert.match(control,/UNIQUE KEY uq_command_key\(command_key\)/);
  assert.match(control,/SELECT id FROM agent_control_guidance WHERE command_key=\?/);
  assert.match(control,/CREATE TABLE IF NOT EXISTS agent_command_history/);
  assert.match(control,/applied_message_id IS NULL/);
  const auto=read('src/lib/automatic-supervision.ts');
  assert.match(auto,/locked_until<NOW\(\)/);
  assert.match(auto,/UNIQUE KEY uq_supervision_source_event\(source_event_id\)/);
  assert.match(auto,/locked_until=NULL/);
});

test('TEST 10: V3 additions are additive and preserve existing settings and data',()=>{
  const control=read('src/lib/agent-control.ts');
  assert.doesNotMatch(control,/DROP\s+TABLE|TRUNCATE\s+TABLE/i);
  assert.match(read('src/lib/automatic-supervision.ts'),/INSERT IGNORE/);
  assert.match(read('src/lib/automatic-supervision.ts'),/AGENT_AUTO_WORK_DAILY_CAP/);
  assert.match(read('src/lib/schema-health.ts'),/agent_supervision_queue/);
  assert.match(read('src/lib/website-chat.ts'),/WHERE conversation_id=\?/);
  assert.match(read('src/lib/website-chat.ts'),/visitor_hash CHAR\(64\) PRIMARY KEY/);
  assert.match(read('src/app/api/cron/automation/route.ts'),/dailyWorkScan/);
  assert.match(read('src/app/api/cron/automation/route.ts'),/dispatchScheduledWork/);
  const workAgent=read('src/lib/agents/work-agent.ts');
  assert.match(workAgent,/syncVerifiedPartnerKnowledge/);
  assert.match(workAgent,/updateInstruction\(Number\(existing\.id\)/);
  assert.match(workAgent,/createInstruction\(/);
  assert.doesNotMatch(workAgent,/SELECT[^\n]*private_notes|SELECT[^\n]*phone|SELECT[^\n]*whatsapp/i);
});

test('TEST 11: significant events trigger the automatic worker without triple AI calls for normal replies',()=>{
  const rules=load('automatic-supervision-rules.js');
  assert.equal(rules.classifyAgentEvent('reply','ok',{reason:'normal'}),null);
  assert.equal(rules.classifyAgentEvent('mode_changed','ok',{}),null);
  assert.equal(rules.classifyAgentEvent('reply_repeat_guarded','needs_staff',{}).immediateCorrection,true);
  const auto=read('src/lib/automatic-supervision.ts');
  assert.match(auto,/created_at>=NOW\(\)-INTERVAL 1 HOUR/);
  assert.match(auto,/AGENT_AUTO_WORK_DAILY_CAP/);
  assert.match(auto,/AGENT_AUTO_SUPERVISOR_DAILY_CAP/);
  assert.match(read('src/app/api/cron/automation/route.ts'),/processAutomaticSupervision\(\{workLimit:3,supervisorLimit:2\}\)/);
  assert.match(read('src/app/api/cron/ai-replies/route.ts'),/processAutomaticSupervision/);
});

test('TEST 12: dashboard exposes real command lifecycle, verification and actual performance counters',()=>{
  const control=read('src/lib/agent-control.ts');
  assert.match(control,/agentPerformanceMetrics/);
  assert.match(control,/FROM agent_command_history/);
  assert.match(control,/CREATE TABLE IF NOT EXISTS agent_command_history/);
  const ui=read('src/app/admin/ai-agents/AgentDashboard.tsx');
  assert.match(ui,/Command accountability &amp; verification/);
  assert.match(ui,/CMD-\{String\(item\.id\)/);
  assert.match(ui,/Lifecycle stage/);
  assert.match(ui,/Verification/);
  assert.match(ui,/Actual recorded events from MySQL/);
  assert.match(ui,/Automatic Work checks use at most/);
});

test('controlled DB fixture: a customer command is created once, applied to Sales, verified and completed',async()=>{
  const db=load('db.js');
  const control=load('agent-control.js');
  let nextId=500;
  const commands=new Map();
  const execute=async(sql,args=[])=>{
    const placeholders=(sql.match(/\?/g)||[]).length;
    if(placeholders!==args.length)throw new Error(`placeholder mismatch ${placeholders}/${args.length}: ${sql.slice(0,100)}`);
    if(sql.includes('SELECT id FROM agent_control_guidance WHERE command_key=?')){
      const row=[...commands.values()].find(c=>c.command_key===args[0]);
      return [row?[{id:row.id}]:[],[]];
    }
    if(sql.includes('INSERT INTO agent_control_guidance')){
      const row={id:nextId++,command_key:args[7],source:args[0],target:args[1],body:args[2],status:args[4],persistent:Number(args[18])===1,
        scope_type:args[9],customer_id:args[10],conversation_id:args[11],applied_at:null,applied_message_id:null,applied_count:0};
      commands.set(row.id,row);return [{insertId:row.id,affectedRows:1},[]];
    }
    if(sql.includes('SELECT id,persistent,scope_type FROM agent_control_guidance')){
      return [[...commands.values()].filter(c=>args.includes(c.id)&&c.status==='active'),[]];
    }
    if(sql.includes('UPDATE agent_control_guidance SET status=?,applied_at=NOW()')){
      const id=Number(args.at(-1)),row=commands.get(id);if(row){row.status=args[0];row.applied_at=new Date();row.applied_message_id=null;}return [{affectedRows:row?1:0},[]];
    }
    if(sql.includes('SELECT id,persistent FROM agent_control_guidance')){
      return [[...commands.values()].filter(c=>c.applied_at&&c.applied_message_id==null),[]];
    }
    if(sql.includes('UPDATE agent_control_guidance SET applied_message_id=?')){
      const id=Number(args.at(-1)),row=commands.get(id);if(row){row.applied_message_id=args[0];row.status=args[2];row.verification_result=args[1];}return [{affectedRows:row?1:0},[]];
    }
    if(sql.includes('SELECT customer_id FROM conversations WHERE id=?'))return [[{customer_id:7}],[]];
    if(sql.includes('SELECT id,command_key,source,target,body,kind,summary,scope_type')){
      const target=args[0],customerId=args[1],conversationId=args[2];
      return [[...commands.values()].filter(c=>c.target===target&&c.status==='active'&&(
        c.scope_type==='global'||(c.scope_type==='customer'&&c.customer_id===customerId)||(c.scope_type==='conversation'&&c.conversation_id===conversationId)
      )),[]];
    }
    if(sql.includes('SELECT id,status FROM agent_supervision_queue'))return [[],[]];
    if(sql.includes('INSERT IGNORE INTO agent_supervision_queue'))return [{insertId:900,affectedRows:1},[]];
    if(/^\s*SELECT/i.test(sql))return [[],[]];
    return [{affectedRows:1,insertId:nextId++},[]];
  };
  db.db=()=>({execute});
  db.rows=async(sql,args=[])=>{const [list]=await execute(sql,args);return list||[]};
  db.one=async(sql,args=[])=>{const [list]=await execute(sql,args);return (list&&list[0])||null};
  const options={commandKey:'fixture-repeat-customer-7',scopeType:'customer',customerId:7,conversationId:9,priority:95,reason:'Repeated answer',completionCondition:'Apply on next reply'};
  const id=await control.createGuidance('work','sales','Do not repeat the previous answer.', 'fixture evidence','fixture-work',true,options);
  const duplicate=await control.createGuidance('work','sales','Do not repeat the previous answer.', 'fixture evidence','fixture-work',true,options);
  assert.equal(id,duplicate);assert.equal(commands.size,1);
  assert.equal(commands.get(id).status,'active');assert.equal(commands.get(id).scope_type,'customer');
  assert.equal(await control.markGuidanceApplied([id],9,'A new answer for the same customer.'),1);
  assert.equal(commands.get(id).status,'applied');
  assert.equal(await control.verifyAppliedGuidance(9,777,'A new answer for the same customer.'),1);
  assert.equal(commands.get(id).applied_message_id,777);
  assert.equal(commands.get(id).status,'completed');
  assert.match(commands.get(id).verification_result,/Reply #777 was sent/);

  // Controlled event fixture: the repeated-answer event creates a real customer-scoped command.
  const automatic=load('automatic-supervision.js');
  const observed=await automatic.observeAgentEvent({
    eventId:888,conversationId:9,eventType:'reply_repeat_guarded',status:'needs_staff',details:{reason:'same answer'},
  });
  assert.ok(observed.commandId>0);
  const automaticCommand=commands.get(observed.commandId);
  assert.match(automaticCommand.body,/do not repeat the previous answer/i);
  assert.equal(automaticCommand.scope_type,'customer');
  assert.equal(automaticCommand.status,'active');
  const consumed=await control.activeAgentGuidance('sales',{conversationId:9});
  assert.ok(consumed.some(item=>item.id===observed.commandId),'customer-scoped command reaches Sales context');
});
