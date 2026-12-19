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
  assert.match(partners,/partnerContextForSales/);
  assert.match(route,/adminDenied\(\)/);
  assert.match(page,/isAdmin\(\)/);
  assert.match(read('src/lib/ai.ts'),/partnerContextForSales/);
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
