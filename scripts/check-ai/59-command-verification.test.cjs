const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const load = require('./lib.cjs');
const root = path.join(__dirname, '..', '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('verification: a repeat instruction is judged from the actual reply, not from message delivery', () => {
  const v = load('command-verification-rules.js');
  const body = 'For this customer only: do not repeat the previous answer.';
  const prev = 'The Toyota RAV4 costs $12,500. Would you like the photos?';
  assert.equal(v.deterministicCommandVerdict({ body, reply: prev, previousReply: prev }).verdict, 'failed');
  assert.equal(v.deterministicCommandVerdict({ body, reply: 'Thanks - do you need shipping to Mogadishu?', previousReply: prev }).verdict, 'passed');
  assert.equal(v.deterministicCommandVerdict({ body, reply: 'A fresh useful answer.', previousReply: '' }).verdict, 'needs_semantic');
});

test('verification: a price command passes only when the reply quotes the verified USD amount', () => {
  const v = load('command-verification-rules.js');
  const body = 'Correct the previous vehicle statement for stock SC01234. The verified price is $7,000.';
  assert.equal(v.deterministicCommandVerdict({ body, reply: 'The SC01234 is available for $7,000.', previousReply: null }).verdict, 'passed');
  assert.equal(v.deterministicCommandVerdict({ body, reply: 'The SC01234 is available for $5,000.', previousReply: null }).verdict, 'failed');
  assert.equal(v.deterministicCommandVerdict({ body, reply: 'The SC01234 is available. Would you like photos?', previousReply: null }).verdict, 'needs_semantic');
  assert.equal(v.deterministicCommandVerdict({ body: 'Be polite and short.', reply: 'Sure.', previousReply: null }).verdict, 'needs_semantic');
});

test('verification: command completion requires semantic evidence and cannot be satisfied by an outbound message id alone', () => {
  const control = read('src/lib/agent-control.ts');
  assert.match(control, /semanticVerifyCommand/);
  assert.match(control, /deterministicCommandVerdict/);
  assert.match(control, /verification_state='passed'/);
  assert.match(control, /verification_state='failed'/);
  assert.match(control, /'verification_failed'/);
  assert.match(control, /'reopened'/);
  assert.match(control, /'escalated'/);
  assert.match(control, /the command is not marked complete/i);
  assert.match(control, /attempts>=2/);
  assert.match(control, /command_verification_failed/);
  assert.doesNotMatch(control, /verified\+\+;[^\n]*\n\s*}\n\s*if\(verified\)\{/);
});

test('automation cost limits are database-backed and feed the budget checks', () => {
  const control = read('src/lib/agent-control.ts');
  assert.match(control, /work_cooldown_minutes/);
  assert.match(control, /work_daily_cap/);
  assert.match(control, /supervisor_cooldown_minutes/);
  assert.match(control, /supervisor_daily_cap/);
  assert.match(control, /setAutomationLimits/);
  const auto = read('src/lib/automatic-supervision.ts');
  assert.match(auto, /workCooldownMinutes/);
  assert.match(auto, /supervisorDailyCap/);
  assert.match(auto, /policy\?\.work_daily_cap/);
  assert.match(read('src/app/api/admin/ai-agents/route.ts'), /case 'automation_limits'/);
});

test('Work/Supervisor analysis JSON truncation is retried with a larger token cap', () => {
  const control = read('src/lib/agent-control.ts');
  assert.match(control, /callAgentModel\(2400\)/);
  assert.match(control, /finish_reason !== 'length'/);
  assert.match(control, /callAgentModel\(4000\)/);
});

test('persistent global guidance does not trigger a semantic model call on every reply', () => {
  const control = read('src/lib/agent-control.ts');
  assert.match(control, /else if\(persistent\)/);
  assert.match(control, /no per-reply semantic call/);
});
