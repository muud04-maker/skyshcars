const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('whatsapp supplier contacts are explicitly verified and enabled before ingestion', () => {
  const gr = read('src/lib/group-reader.ts');
  assert.match(gr, /CREATE TABLE IF NOT EXISTS whatsapp_supplier_sources/);
  assert.match(gr, /isSupplierContactAllowed/);
  assert.match(gr, /verification_status=\\'verified\\'/);
  assert.match(gr, /gid\.endsWith\('@g\.us'\)/);
  const ingest = read('src/app/api/bridge/whatsapp-group/route.ts');
  assert.match(ingest, /isSupplierContactAllowed\(name,gid\)/);
  assert.match(ingest, /Source is not authorized/);
  assert.match(read('src/app/api/bridge/whatsapp-group/config/route.ts'), /enabledSupplierContacts\(\)/);
  const bridge = read('tools/whatsapp-group-bridge/server.js');
  assert.match(bridge, /function contactAllowed/);
  assert.match(bridge, /allowedContacts\.some/);
  assert.match(bridge, /chat\.isGroup \? groupAllowed\(chat\) : contactAllowed\(chat\)/);
});

test('AI automation pause is enforced in the telegram queue, bridge ingestion, and automatic supervision', () => {
  assert.match(read('src/lib/automation-pause.ts'), /ai_automation_paused/);
  assert.match(read('src/lib/telegram-automation.ts'), /isAutomationPaused\(\)\) return \[\]/);
  assert.match(read('src/lib/automatic-supervision.ts'), /skipped: 'AI automation paused'/);
  assert.match(read('src/app/api/bridge/whatsapp-group/route.ts'), /AI automation is paused/);
  assert.match(read('src/app/api/admin/ai-automation/route.ts'), /setAutomationPaused/);
});

test('AI automation and integrations dashboards and APIs exist with navigation links', () => {
  assert.match(read('src/app/admin/ai-automation/page.tsx'), /AiAutomationClient/);
  assert.match(read('src/app/admin/ai-automation/AiAutomationClient.tsx'), /Vehicle import queue/);
  assert.match(read('src/app/admin/ai-automation/AiAutomationClient.tsx'), /Facebook publication/);
  assert.match(read('src/app/admin/ai-automation/AiAutomationClient.tsx'), /Pause all automation/);
  assert.match(read('src/app/admin/integrations/page.tsx'), /IntegrationsClient/);
  assert.match(read('src/app/admin/integrations/IntegrationsClient.tsx'), /Credential status/);
  assert.match(read('src/app/admin/_components/AdminShell.tsx'), /\/admin\/ai-automation/);
  assert.match(read('src/app/admin/_components/AdminShell.tsx'), /\/admin\/integrations/);
  assert.match(read('src/app/api/admin/ai-automation/route.ts'), /facebookPublishPreflight/);
});
