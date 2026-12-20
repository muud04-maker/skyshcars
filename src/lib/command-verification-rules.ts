/*
  Deterministic pre-checks for the command-verification lifecycle.
  Sending a reply is NOT proof that an instruction was followed. These pure rules handle the
  objectively testable cases and return needs_semantic for everything else so an independent
  semantic verifier can judge the actual reply text against the command.
*/

export type VerificationVerdict = 'passed' | 'failed' | 'needs_semantic';
export type CommandVerificationCheck = { verdict: VerificationVerdict; reason: string; source: 'deterministic' };

function usdAmounts(text: string) {
  return [...String(text || '').matchAll(/\$\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g)]
    .map(m => Number(String(m[1]).replace(/,/g, ''))).filter(Number.isFinite);
}

function replyWords(text: string) {
  return new Set(String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 1));
}

export function replySimilarity(a: string, b: string) {
  const A = replyWords(a), B = replyWords(b);
  if (!A.size || !B.size) return 0;
  let common = 0; for (const w of A) if (B.has(w)) common++;
  return common / Math.max(A.size, B.size);
}

export function deterministicCommandVerdict(input: {
  body: string;
  completionCondition?: string | null;
  reply: string;
  previousReply?: string | null;
  expectedStockNo?: string | null;
  expectedPriceUsd?: number | null;
}): CommandVerificationCheck | null {
  const body = String(input.body || '').trim();
  const reply = String(input.reply || '').trim();
  if (!body) return null;
  if (!reply) return { verdict: 'failed', reason: 'No reply text was recorded to verify.', source: 'deterministic' };

  // 1) "Do not repeat" instructions can be checked against the previous AI reply.
  if (/(do not|don't|never|avoid)\s+(the\s+)?(repeat|repeating|duplicate)|same (answer|reply)|repeated answer/i.test(body)) {
    const previous = String(input.previousReply || '').trim();
    if (!previous) return { verdict: 'needs_semantic', reason: 'No previous AI reply was available for a repetition comparison.', source: 'deterministic' };
    const similarity = replySimilarity(previous, reply);
    if (similarity >= 0.8) return { verdict: 'failed', reason: `The reply repeats the previous AI reply (similarity ${similarity.toFixed(2)}).`, source: 'deterministic' };
    return { verdict: 'passed', reason: `The reply is different from the previous AI reply (similarity ${similarity.toFixed(2)}).`, source: 'deterministic' };
  }

  // 2) Price corrections that name an explicit verified USD price must match that amount.
  const bodyAmounts = usdAmounts(body);
  const replyAmounts = usdAmounts(reply);
  const priceCommand = /verified price|correct(?:ed)? price|price is|price_usd|expected price|quoted price/i.test(body);
  const expected = Number(input.expectedPriceUsd || bodyAmounts[0] || 0);
  const stock = String(input.expectedStockNo || '').trim();
  const mentionsStock = stock
    ? new RegExp('(^|[^A-Za-z0-9])' + stock.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9]|$)', 'i').test(reply)
    : false;
  if (priceCommand && expected > 0 && (bodyAmounts.length > 0 || mentionsStock)) {
    if (replyAmounts.length) {
      if (replyAmounts.some(value => Math.abs(value - expected) >= 1)) {
        return { verdict: 'failed', reason: `The reply quotes USD ${replyAmounts.join(', ')} instead of the verified $${expected.toLocaleString('en-US')}.`, source: 'deterministic' };
      }
      return { verdict: 'passed', reason: `The reply quotes the verified USD amount $${expected.toLocaleString('en-US')}.`, source: 'deterministic' };
    }
    return { verdict: 'needs_semantic', reason: 'The reply does not state the corrected USD price; semantic verification is required.', source: 'deterministic' };
  }

  return { verdict: 'needs_semantic', reason: 'No deterministic rule matched this command; semantic verification is required.', source: 'deterministic' };
}
