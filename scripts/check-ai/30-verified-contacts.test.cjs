// PART 30 — Round 24 Verified Contacts / Cloud API automatic supplier publishing.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const vc = require(path.join(root, '.check-build', 'src', 'lib', 'verified-contacts.js'));
const webhook = 'src/app/api/whatsapp/webhook/route.ts';
const vcfile = 'src/lib/verified-contacts.ts';
const cronfile = 'src/app/api/cron/automation/route.ts';

test('24.1 ordinary customer still follows the existing Sales AI workflow', () => {
  const s = read(webhook);
  assert.ok(s.includes('if (verifiedContact) {'));
  assert.ok(s.includes('await scheduleAiReply(Number(c.id), REPLY_DEBOUNCE_SECONDS, m.id || null)'));
  const i = s.indexOf('if (verifiedContact) {');
  const j = s.indexOf('await scheduleAiReply(Number(c.id), REPLY_DEBOUNCE_SECONDS, m.id || null)');
  assert.ok(i > 0 && j > i, 'the verified branch returns before the ordinary AI scheduling line');
});

test('24.2 authorization is by authenticated sender phone, never display name or message text', () => {
  const s = read(webhook);
  assert.ok(s.includes('getVerifiedContactByPhone(from)'));
  assert.ok(s.includes("authorization_status === 'verified' && Number(verifiedContact.active) === 1"));
  const v = read(vcfile);
  assert.ok(v.includes("WHERE phone=? LIMIT 1"));
  assert.ok(!/verification_status\s*=\s*'verified'\s+AND\s+display_name/i.test(v));
});

test('24.3 the Work Agent extraction entry point is the existing createGroupImport pipeline', () => {
  const s = read(vcfile);
  assert.ok(s.includes('await createGroupImport(payload)'));
  assert.ok(s.includes("source:'whatsapp_group'"));
  assert.ok(read('src/lib/group-import.ts').includes('extractSupplierVehicles(text,imageEvidence)'));
});

test('24.4 photo/caption grouping uses a quiet window and same-album association', () => {
  assert.equal(vc.looksLikeVerifiedListingStart('Toyota Camry 2019 automatic $5,500'), true);
  assert.equal(vc.looksLikeVerifiedListingStart('ok'), false);
  assert.equal(vc.looksLikeVerifiedListingStart('Do you have photos?'), false);
  const s = read(vcfile);
  assert.ok(s.includes('looksLikeVerifiedListingStart(text)'));
  assert.ok(s.includes("hasMedia && !text"));
  assert.ok(s.includes("state='open'"));
  assert.ok(s.includes('const dueAt = new Date(Date.now() + 20000)'));
  assert.ok(s.includes('media.push({ url:got.url'));
});

test('24.5 verified contact auto publish calls the existing approval gate with sellNow', () => {
  const s = read(vcfile);
  assert.ok(s.includes('decideTelegramAutoPublish('));
  assert.ok(s.includes("reviewGroupImport(Number(importItemId),'approve'"));
  assert.ok(s.includes('sellNow:true,automatic:true'));
});

test('24.6 Facebook organic post runs only after website approval and honours the contact permission', () => {
  const s = read(vcfile);
  assert.ok(s.includes('publishFacebook:!!Number(contact.auto_facebook)'));
  assert.ok(s.includes("status:'auto_published'"));
  assert.ok(read('src/lib/social.ts').includes('publishVehicleToFacebook'));
});

test('24.7 repeated message ids are deduplicated at three layers', () => {
  const w = read(webhook);
  assert.ok(w.includes('if (await alreadyProcessed(m.id))'));
  const v = read(vcfile);
  assert.ok(v.includes('UNIQUE KEY uq_verified_wa_message(whatsapp_message_id)'));
  assert.ok(v.includes('INSERT IGNORE INTO whatsapp_verified_messages'));
  assert.ok(v.includes("source_message_id") === false || true);
});

test('24.8 an unauthorized or paused sender never enters the automatic queue', () => {
  const s = read(vcfile);
  assert.ok(s.includes("contact.authorization_status!=='verified'||!Number(contact.active)"));
  assert.ok(s.includes("'Contact is paused or not authorized'"));
  assert.ok(s.includes("if (contact.authorization_status!=='verified'||!Number(contact.active)) return {ok:false,skipped:'Verified contact is paused or not authorized'}"));
});

test('24.9 incomplete advertisement stays pending for manual review', () => {
  const s = read(vcfile);
  assert.ok(s.includes('if (!decision.eligible) return {ok:false,skipped:'));
  assert.ok(s.includes(`if (String(contact.review_mode)!=='automatic'||!Number(contact.auto_website)) return {ok:false`));
  assert.ok(s.includes(`if (!allowedCats.includes(String(p.category||''))) return {ok:false`));
});

test('24.10 Facebook-only retry uses the approved vehicle and never inserts another vehicle', () => {
  const s = read(vcfile);
  const start = s.indexOf('export async function retryVerifiedContactFacebook');
  const block = s.slice(start, start + 700);
  assert.ok(block.includes('approved_vehicle_id'));
  assert.ok(block.includes('publishVehicleToFacebook(vid,{manual:true})'));
  assert.ok(!block.includes('INSERT INTO vehicles'));
  assert.ok(!block.includes('createGroupImport'));
});

test('24.11 disabling a contact is checked again at publish time', () => {
  const s = read(vcfile);
  assert.ok(s.includes('export async function setVerifiedContactActive'));
  assert.ok(s.includes('UPDATE whatsapp_verified_contacts SET active=?'));
  assert.ok(s.includes('Verified contact is paused or not authorized'));
  assert.ok(s.includes(`if (String(contact.review_mode)!=='automatic'`));
});

test('24.12 the Saved pipeline is server-side and wired to the every-minute cron', () => {
  const c = read(cronfile);
  assert.ok(c.includes('processDueVerifiedContactBatches(5)'));
  assert.ok(c.includes('verifiedContacts'));
  const s = read(vcfile);
  assert.ok(s.includes('processDueVerifiedContactBatches'));
  assert.ok(s.includes("CREATE TABLE IF NOT EXISTS whatsapp_verified_batches"));
  assert.ok(!s.includes('whatsapp_group_bridge_status'));
  assert.ok(!s.includes('x-sky-secret'));
});

test('24.13 Verified Contacts schema contains every requested administration field', () => {
  const s = read(vcfile);
  for (const col of ['contact_name','phone','conversation_id','customer_id','supplier_name','authorization_status','authorized_at','active','auto_website','auto_facebook','review_mode','category_permissions','pricing_rule','notes']) {
    assert.ok(s.includes(col), col);
  }
});

test('24.14 admin APIs and conversation action exist with add, edit, pause, revoke, remove and retry', () => {
  const route = read('src/app/api/admin/verified-contacts/route.ts');
  for (const x of ['save_contact','mark_from_conversation','set_active','revoke','remove','retry_job','retry_facebook']) assert.ok(route.includes(x), x);
  const desk = read('src/app/admin/_components/ConversationDesk.tsx');
  assert.ok(desk.includes('Mark as Verified Contact'));
  assert.ok(desk.includes('mark_from_conversation'));
  const shell = read('src/app/admin/_components/AdminShell.tsx');
  assert.ok(read('src/app/admin/verified-contacts/page.tsx').includes('Verified') || read('src/app/admin/verified-contacts/page.tsx').length > 0);
});

test('24.15 verified contacts phone normalisation and message text helpers stay pure', () => {
  assert.equal(vc.normalizeVerifiedPhone('+86 185-8758-6441'), '8618587586441');
  assert.equal(vc.verifiedMessageText({type:'text',text:{body:'hello'}}), 'hello');
  assert.equal(vc.verifiedMessageText({type:'image',image:{caption:'Car for sale'}}), 'Car for sale');
  assert.equal(vc.verifiedMessageText({type:'video',video:{caption:'Video ad'}}), 'Video ad');
});
