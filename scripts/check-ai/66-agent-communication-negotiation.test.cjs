const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..','..');const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
test('three agents stay separate and share owner examples, partner context and negotiation policy',()=>{
  assert.match(read('src/lib/agents/sales-agent.ts'),/SALES_SYSTEM/);
  assert.match(read('src/lib/agents/work-agent.ts'),/WORK_SYSTEM/);
  assert.match(read('src/lib/agents/supervisor-agent.ts'),/SUPERVISOR_SYSTEM/);
  const wf=read('src/lib/agent-workflow.ts');
  for (const k of ['owner_sales_examples','owner_approved_knowledge','negotiation_policy','verified_partner_context']) assert.match(wf,new RegExp(k));
  assert.match(wf,/recentStaffReferences/); assert.match(wf,/staffReferences/); assert.match(wf,/shippingPartnerContextForSales|partnerContextForSales/);
  const n=read('src/lib/negotiation-policy.ts'); assert.match(n,/USD 100/); assert.match(n,/shipping/); assert.match(n,/final\/last price/); assert.match(n,/ONE discount/);
  assert.match(read('src/lib/ai.ts'),/negotiationNote/); assert.doesNotMatch(read('src/lib/ai.ts'),/payment details, bank details, discounts, inspections/);
  assert.match(read('src/lib/agents/workflow-coordinator.ts'),/runSalesAgent[\s\S]*runWorkAgent[\s\S]*runSupervisorAgent/);
});
