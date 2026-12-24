const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('authenticated staff photo send bypasses AI review/takeover hold; AI send remains guarded', () => {
  const photos = read('src/lib/whatsapp-photos.ts');
  const route = read('src/app/api/admin/conversations/[id]/photos/route.ts');
  assert.match(photos, /opts: { manual\?: boolean } = {}/);
  assert.match(photos, /if \(!opts\.manual\) \{/);
  assert.match(photos, /paused_by==='supervisor_wait'/);
  assert.match(route, /\{ manual: true \}/);
});

test('a staff-authorized final discount is recognized by turn review after reload', () => {
  const src = read('src/lib/turn-oversight.ts');
  assert.match(src, /let priorFinal=Number\(previous\?\.final_offer\|\|0\)/);
  assert.match(src, /sender='human' AND direction='outbound'/);
  assert.match(src, />=\s*Number\(unit\.price_usd\)-100/);
  assert.match(src, /inspectTurn\(candidate,i\.words,cars,target,policy,priorFinal/);
});

test('bare numeric answers update the USD budget slot and known years do not', () => {
  const src = read('src/lib/ai-rules/slots.ts');
  assert.match(src, /const bare = t\.trim\(\)\.match/);
  assert.match(src, /n >= 500 && !\(n >= 1900 && n <= 2100\)/);
  assert.match(src, /out\.budget_usd = n/);
  const compose = read('src/lib/sales-compose.ts');
  assert.match(compose, /Persist numeric budget\/slot answers here too/);
  assert.match(compose, /extractSlots\(text, \{\}, st\.slots \|\| \{\}\)/);
});

test('vehicle picker can sort vehicles by time or price and still filters car vs motorcycle', () => {
  const src = read('src/app/admin/_components/DeskPanels.tsx');
  assert.match(src, /export type VehicleSort = 'newest' \| 'price_asc' \| 'price_desc' \| 'updated' \| 'oldest'/);
  assert.match(src, /sortVehiclePicker/);
  assert.match(src, /Price: low to high/);
  assert.match(src, /Price: high to low/);
  assert.match(src, /Newest listed/);
  assert.match(src, /kind !== 'all' && String\(v\.category \|\| ''\) !== kind/);
});


test('supervisor review warnings are non-blocking staff flags, not 30-day administrative holds', () => {
  const state = read('src/lib/conversation-state.ts');
  const oversight = read('src/lib/turn-oversight.ts');
  assert.doesNotMatch(state, /paused_by='supervisor_wait', ai_paused_until=DATE_ADD/);
  assert.match(state, /review_flagged_soft/);
  assert.match(oversight, /d\.reviewBlock=undefined/);
  assert.match(oversight, /draft_review_flagged/);
});
