const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const load=require('./lib.cjs');
const root=path.join(__dirname,'..','..'); const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
test('every sent Sales reply enters an immediate Work reply-quality review',()=>{
  const r=load('automatic-supervision-rules.js'); const s=r.classifyAgentEvent('reply_quality_review','ok',{});
  assert.equal(s.issue,'reply_quality_review'); assert.equal(s.requiresAiReview,true); assert.equal(s.immediateCorrection,false);
  assert.match(read('src/lib/sales-engine.ts'),/reply_quality_review/);
  const a=read('src/lib/automatic-supervision.ts'); assert.match(a,/signal\.issue !== 'reply_quality_review'/);
  const w=read('src/lib/agents/work-agent.ts'); assert.match(w,/QUALITY AUDIT MODE/); assert.match(w,/QA PASS/); assert.match(w,/QA FAIL/);
});
test('budget range 2000-3000 is not misread as model year 2000',()=>{
  const r=load('automatic-supervision-rules.js');
  assert.equal(r.detectRequestedYearMismatch('Which cars ranges from 2000-3000','2021 Geely Emgrand $3,000'),null);
  assert.equal(r.detectRequestedYearMismatch('between 2000 and 3000','2018 Haima M6'),null);
  assert.ok(r.detectRequestedYearMismatch('Do you have a 2013 R6?','2025 Kawasaki Ninja 500'));
});


test('a correct multi-listing reply is not flagged as a price contradiction',()=>{
  const r=load('automatic-supervision-rules.js');
  const multi='We have 2013 R6 at $4,188 (stock A508), 2012 R6 at $4,061 (stock A329), and 2014 R6 at $3,650 (stock A324).';
  assert.equal(r.detectStockPriceContradiction(multi,{stock_no:'A508',price_usd:4188,brand:'Yamaha',model:'R6'}),null);
  assert.ok(r.detectStockPriceContradiction('Stock A508 is $5,000.',{stock_no:'A508',price_usd:4188}));
});
