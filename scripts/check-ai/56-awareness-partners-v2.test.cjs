const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const load=require('./lib.cjs');
const root=path.join(__dirname,'..','..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('customer emotion detection uses wording and repetition without inventing private traits',()=>{
  const a=load('conversation-awareness.js');
  assert.equal(a.detectCustomerEmotion('I ALREADY SAID price??!!',['What is the price?']).emotion,'frustrated');
  assert.equal(a.detectCustomerEmotion('I need this today please').emotion,'urgent');
  assert.equal(a.detectCustomerEmotion('I do not understand which one').emotion,'confused');
  assert.equal(a.detectCustomerEmotion('Thank you, that was helpful').emotion,'appreciative');
});

test('repeated AI answers are detected and replaced by a human escalation',()=>{
  const a=load('conversation-awareness.js');
  const old='Yes, the 2018 Toyota Prado is available for $35,000. Would you like shipping?';
  assert.equal(a.repeatedReply(old,[old]),true);
  assert.match(a.repetitionEscalation('en'),/passing the conversation to a teammate/i);
  assert.match(a.repetitionEscalation('ar'),/\u0641\u0631\u064a\u0642\u0646\u0627/);
  const core=read('src/lib/ai-rules/engine-core.ts');
  assert.match(core,/reply_repeat_guarded/);
  assert.match(core,/repetitionEscalation/);
  assert.match(read('src/lib/sales-compose.ts'),/awarenessNote/);
});

test('DeepSeek media uses its official vision model and dedicated ASR endpoint',()=>{
  const media=read('src/lib/media-ai.ts');
  assert.match(media,/DEEPSEEK_API_KEY/);
  assert.match(media,/image_url/);
  assert.match(media,/deepseek-flash/);
  assert.match(media,/\/v1\/tools\/asr/);
  assert.doesNotMatch(media,/deepseek-audio/);
  assert.doesNotMatch(media,/Gemini/);
  const names=['DEEPSEEK_API_KEY','MEDIA_AI_API_KEY','OPENAI_API_KEY','MEDIA_AI_BASE_URL','DEEPSEEK_MEDIA_BASE_URL','MEDIA_AI_VISION_MODEL','DEEPSEEK_VISION_MODEL','DEEPSEEK_MEDIA_VISION_MODEL'];
  const saved=Object.fromEntries(names.map(name=>[name,process.env[name]]));
  try{
    process.env.DEEPSEEK_API_KEY='test-key';
    for(const name of names.slice(1))delete process.env[name];
    const config=load('media-ai.js').mediaAiConfigSummary();
    assert.equal(config.provider,'deepseek');
    assert.equal(config.visionModel,'deepseek-flash');
    assert.equal(config.speechEndpoint,'https://api.deepseek.com/v1/tools/asr');
    assert.equal(config.transcriptionModel,'DeepSeek ASR');
  }finally{
    for(const [name,value] of Object.entries(saved)){
      if(value===undefined)delete process.env[name];
      else process.env[name]=value;
    }
  }
});

test('runtime AI defaults use the currently supported DeepSeek Flash model',()=>{
  const files=['ai.ts','customer-memory.ts','language-detect.ts','vehicle-extraction.ts','social.ts','readiness.ts','agent-control.ts'];
  for(const file of files)assert.doesNotMatch(read(`src/lib/${file}`),/process\.env\.DEEPSEEK_MODEL\s*\|\|\s*['"]deepseek-chat['"]/);
  assert.match(read('src/lib/ai.ts'),/DEEPSEEK_MODEL \|\| 'deepseek-flash'/);
  for(const file of ['ai.ts','customer-memory.ts','language-detect.ts','vehicle-extraction.ts','social.ts','agent-control.ts']){
    assert.match(read(`src/lib/${file}`),/thinking\s*:\s*\{\s*type\s*:\s*['"]disabled['"]\s*\}/);
  }
  assert.match(read('src/lib/media-ai.ts'),/DIRECT_DEEPSEEK\(\).*thinking:\{type:'disabled'\}/);
  assert.match(read('.env.example'),/DEEPSEEK_MODEL=deepseek-flash/);
  assert.match(read('.env.example'),/DEEPSEEK_VISION_MODEL=deepseek-flash/);
  assert.doesNotMatch(read('.env.example'),/DEEPSEEK_TRANSCRIPTION_MODEL=deepseek-audio/);
});

test('partner directory is verified, admin-only and hides private contacts from customer AI',()=>{
  const partners=read('src/lib/partners.ts');
  const route=read('src/app/api/admin/partners/route.ts');
  const page=read('src/app/admin/partners/page.tsx');
  assert.match(partners,/skycars_partners/);
  assert.match(partners,/share_contact/);
  assert.match(partners,/private_notes/);
  assert.match(partners,/contact:row\.share_contact/);
  assert.match(partners,/shippingPartnerContextForSales|partnerContextForSales/);
  assert.match(route,/adminDenied\(\)/);
  assert.match(page,/isAdmin\(\)/);
  assert.match(read('src/lib/ai.ts'),/shippingPartnerContextForSales|partnerContextForSales/);
});

test('homepage exposes real machinery and vehicle extraction recognizes machinery prices',()=>{
  const home=read('src/app/page.tsx');
  const ui=read('src/components/sky-cars-homepage/SkyCarsHomepage.tsx');
  const form=read('src/app/admin/vehicles/_components/VehicleForm.tsx');
  const extractor=read('src/lib/vehicle-extraction.ts');
  assert.match(home,/category: 'machinery'/);
  assert.match(home,/Heavy Machinery/);
  assert.match(ui,/Buy Cars, Motorcycles &amp; Machinery/);
  assert.match(ui,/option value="machinery"/);
  assert.match(form,/String\(draft\.price_currency \|\| ''\)\.toUpperCase\(\) === 'USD'/);
  assert.match(extractor,/excavator/);
});

test('agent workspace is separate from AI training and has no Overview homepage',()=>{
  const shell=read('src/app/admin/_components/AdminShell.tsx');
  const index=read('src/app/admin/ai-agents/page.tsx');
  const dashboard=read('src/app/admin/ai-agents/AgentDashboard.tsx');
  assert.match(shell,/id: 'ai-agents', label: 'AI Agents'/);
  assert.match(shell,/\/admin\/ai-agents\/supervisor/);
  assert.match(shell,/\/admin\/ai-agents\/work/);
  assert.doesNotMatch(shell,/label: 'AI Agent Control Center'/);
  assert.match(index,/redirect\('\/admin\/ai-agents\/supervisor'\)/);
  assert.doesNotMatch(dashboard,/['"]overview['"]|Overview/);
  assert.match(dashboard,/view === 'supervisor' \|\| run\.agent === view/);
  assert.match(dashboard,/view === 'supervisor' \|\| item\.target === view \|\| item\.source === view/);
  assert.match(dashboard,/Supervisor direct command \(activated immediately\)/);
  assert.match(dashboard,/Issue Supervisor command/);
});

test('commands can be updated or reported upward, and verified knowledge can be refreshed',()=>{
  const agent=read('src/lib/agent-control.ts');
  const route=read('src/app/api/admin/ai-agents/route.ts');
  const dashboard=read('src/app/admin/ai-agents/AgentDashboard.tsx');
  assert.match(agent,/export async function updateGuidance/);
  assert.match(agent,/export async function escalateGuidance/);
  assert.match(agent,/export async function updateWorkKnowledge/);
  assert.match(agent,/status,kind,summary/);
  assert.match(agent,/activeNow\?'active':'pending'/);
  assert.match(route,/case 'update_guidance'/);
  assert.match(route,/case 'report_guidance'/);
  assert.match(route,/case 'update_knowledge_link'/);
  assert.match(dashboard,/COMMAND_KINDS/);
  assert.match(dashboard,/Report to \{item\.source === 'supervisor' \? 'Human Admin' : 'Supervisor'\}/);
  assert.match(dashboard,/Update from approved source/);
});

test('Work customer list defaults to candidates, filters by country and auto-loads history',()=>{
  const queue=read('src/app/admin/ai-agents/WorkCustomers.tsx');
  const admin=read('src/app/admin/page.tsx');
  const agent=read('src/lib/agent-control.ts');
  assert.match(queue,/useState\('candidates'\)/);
  assert.match(queue,/Customer country/);
  assert.match(queue,/view:'customer_messages'/);
  assert.match(queue,/Promise\.all\(\[[\s\S]*customer_messages/);
  assert.match(queue,/window\.setInterval/);
  assert.match(queue,/Latest message:/);
  assert.match(agent,/customerCountries/);
  assert.match(agent,/filters:Record<string,string>=\{\s*candidates/);
  assert.match(admin,/Customers by country/);
  assert.match(admin,/Customer list &amp; history/);
});

test('daily homepage highlights rotate without AI calls and include cars, motorcycles and machinery',()=>{
  const highlights=read('src/lib/homepage-highlights.ts');
  const home=read('src/app/page.tsx');
  const renderer=read('src/components/sky-cars-homepage/SkyCarsHomepage.tsx');
  const route=read('src/app/api/admin/ai-agents/route.ts');
  assert.match(highlights,/homepage_daily_highlights/);
  assert.match(highlights,/v\.category IN \('car','motorcycle','machinery'\)/);
  assert.match(highlights,/rotateDailyHighlights/);
  assert.match(highlights,/exactPhotoSql/);
  assert.match(home,/homepageDailyHighlightIds\(3\)/);
  assert.match(home,/highlights=\{highlights\}/);
  assert.match(renderer,/Today's Highlights/);
  assert.match(route,/case 'highlight_add'/);
  const h=load('homepage-highlights.js');
  assert.deepEqual(h.rotateDailyHighlights([1,2,3],0,3),[1,2,3]);
  assert.deepEqual(h.rotateDailyHighlights([1,2,3],86400000,3),[2,3,1]);
  assert.deepEqual(h.rotateDailyHighlights([1,2,3,4],86400000,3),[2,3,4]);
});
