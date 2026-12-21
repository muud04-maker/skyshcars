// Dec 21: partner coverage knowledge must update its own row, not create a new row every minute.
const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs'), path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','..','src/lib/agents/work-agent.ts'),'utf8');
test('partner knowledge sync looks up its own row by title and scope',()=>{
  assert.ok(src.includes("title='Verified partner coverage' AND scope='shipping' AND active=1"));
  assert.ok(!src.includes("source='work_verified_partner_sync'"),'the source column is always ai_training_center - never look it up by that');
});
test('Sales playbook has the human-voice and verified shipping partner sections',()=>{
  const pb=fs.readFileSync(path.join(__dirname,'..','..','docs/agents/SALES_PLAYBOOK.md'),'utf8');
  assert.ok(pb.includes('Human team voice'));
  assert.ok(pb.includes('Enotina Xpress') && pb.includes('0202352479'));
  assert.ok(pb.includes('Jay Cargo') && pb.includes('Sierra Leone'));
  assert.ok(pb.includes('No other country has a verified named shipping partner'));
});
