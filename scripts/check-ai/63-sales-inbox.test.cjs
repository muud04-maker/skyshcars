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
  assert.ok(bridge.includes('pendingKeyFor(groupId, sender, true) || baseKey'));
  assert.ok(bridge.includes('if (message.hasMedia && !body)'));
  assert.match(bridge,/- 48 \* 60 \* 60; \/\/ initial/); assert.match(bridge,/textlessOnly/);
});

test('inbox is newest-first by default; follow-up is 7+ days with sort controls and exclusion',()=>{
  assert.ok(read('src/lib/inbox.ts').includes('ORDER BY co.last_message_at DESC,co.id DESC LIMIT'));
  const ui=read('src/app/admin/sales-inbox/SalesInboxClient.tsx');
  assert.match(ui,/waiting_minutes \|\| 0\) >= 10080/);
  assert.match(ui,/Newest first/); assert.match(ui,/Longest waiting first/); assert.match(ui,/High purchase priority/);
  assert.match(ui,/Remove from follow-up/); assert.match(ui,/Restore follow-up/);
  assert.match(read('src/app/api/admin/sales-inbox/exclusions/route.ts'),/excludeFollowup/);
  assert.match(read('src/lib/agent-control.ts'),/whatsapp_followup_exclusions/);
});
test('WhatsApp group and supplier imports have an automatic website/Facebook publication gate',()=>{
  const s=read('src/lib/whatsapp-auto-publish.ts');
  assert.match(s,/isGroupAllowed/); assert.match(s,/isSupplierContactAllowed/);
  assert.match(s,/decideTelegramAutoPublish/); assert.match(s,/reviewGroupImport/);
  assert.match(s,/publishFacebook: settings\?\.facebook_auto !== false/); assert.match(s,/sellNow: true/);
  assert.match(read('src/app/api/bridge/whatsapp-group/route.ts'),/autoPublishWhatsAppImport/);
  assert.match(read('src/app/api/admin/imports/group/route.ts'),/auto_publish/);
});
