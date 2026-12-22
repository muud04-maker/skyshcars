// Dec 21: partner coverage knowledge must update its own row, not create a new row every minute.
const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs'), path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','..','src/lib/agents/work-agent.ts'),'utf8');
test('partner knowledge sync looks up its own row by title and scope',()=>{
  assert.ok(src.includes("title='Verified partner coverage' AND scope='shipping' AND active=1"));
  assert.ok(!src.includes("source='work_verified_partner_sync'"),'the source column is always ai_training_center - never look it up by that');
});
test('Sales playbook has the human-voice and the full owner-provided shipping partner directory',()=>{
  const pb=fs.readFileSync(path.join(__dirname,'..','..','docs/agents/SALES_PLAYBOOK.md'),'utf8');
  assert.ok(pb.includes('Human team voice'));
  for(const x of ['Mr. Dudu','+237670045958','Gibrima','+234906965844','Jay Cargo','+23230346555','Enotina Xpress','+233202352479','Pointe-Noire','Kinshasa','Libreville','Douala','Republic of the Congo','Democratic Republic of the Congo','GTC Cargo','+211 919 135 455','BuyPlus','+255 762333666','Victoria Noble Center','BuyPlus Offices']) assert.ok(pb.includes(x), x);
  assert.ok(pb.includes('ask ONE short question which city'));
});
test('shipping partner selection is city-first, country-second and returns one partner only',()=>{
  const p=fs.readFileSync(path.join(__dirname,'..','..','src/lib/partners.ts'),'utf8');
  assert.ok(p.includes('export async function shippingPartnerContextForSales'));
  assert.ok(p.includes('const byCity') && p.includes('const byCountry')); assert.ok(p.includes('address: p.customer_summary'));
  assert.ok(p.includes('recommend ONLY this one contact'));
  assert.ok(p.includes('the customer said Congo'));
  const ai=fs.readFileSync(path.join(__dirname,'..','..','src/lib/ai.ts'),'utf8');
  assert.ok(ai.includes('shippingPartnerContextForSales'));
});
test('owner-provided shipping contacts are present in the database migration notes',()=>{
  const p=fs.readFileSync(path.join(__dirname,'..','..','docs/ROUND23_COMPLETE_SERVER_AUTOMATION_SALES_INTELLIGENCE.md'),'utf8');
  for(const x of ['Mr. Dudu','Gibrima','Jay Cargo','Enotina Xpress']) assert.ok(p.includes(x));
});
