const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..','..');const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
test('Sales WhatsApp Inbox and follow-up desk exist with full-context draft and send path',()=>{
  const page=read('src/app/admin/sales-inbox/page.tsx'); assert.match(page,/Sales WhatsApp Inbox/);
  const ui=read('src/app/admin/sales-inbox/SalesInboxClient.tsx');
  assert.match(ui,/New sales messages/); assert.match(ui,/WhatsApp follow-up desk/); assert.match(ui,/full customer information/);
  assert.match(ui,/Draft follow-up in customer language/); assert.match(ui,/Send WhatsApp follow-up/);
  assert.match(ui,/followup-draft/); assert.match(ui,/conversations\/.*\/reply/);
  assert.match(read('src/app/admin/_components/AdminShell.tsx'),/sales-inbox/);
  const api=read('src/app/api/admin/sales-inbox/followup-draft/route.ts'); assert.match(api,/adminDenied/); assert.match(api,/write_in_language/); assert.match(api,/recent_messages/); assert.match(api,/current_vehicle/); assert.match(api,/saved_slots/); assert.match(api,/preferred_language/);
  assert.match(read('src/app/admin/whatsapp/page.tsx'),/initialFocusId/); assert.match(read('src/app/admin/_components/ConversationDesk.tsx'),/initialFocusId/);
});
test('bridge treats a new price+year listing as a new import and looks back 24h when no checkpoint exists',()=>{
  const bridge=read('tools/whatsapp-group-bridge/server.js');
  assert.match(bridge,/function looksLikeListingStart/); assert.match(bridge,/function pendingKeyFor/);
  assert.match(bridge,/looksLikeListingStart\(body\) \? baseKey/);
  assert.match(bridge,/- 24 \* 60 \* 60; \/\/ initial/);
});
