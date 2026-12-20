/*
  Pure event classification rules for autonomous supervision.
  Normal replies are ignored. Only significant failures, repeats, staff corrections and verified
  contradictions create inspection work, keeping routine customer replies fast and inexpensive.
*/

export type AgentAuthority = 'sales' | 'work' | 'supervisor' | 'human_administrator';
export type SupervisionIssue =
  | 'repeated_answer'
  | 'reply_failure'
  | 'unresolved_customer_question'
  | 'incorrect_vehicle_information'
  | 'missed_sales_opportunity'
  | 'unexpected_agent_failure'
  | 'reply_quality_review';

export type SupervisionSignal = {
  issue: SupervisionIssue;
  severity: 'low' | 'medium' | 'high' | 'critical';
  priority: number;
  immediateCorrection: boolean;
  requiresAiReview: boolean;
  summary: string;
};

const AUTHORITY_RANK: Record<AgentAuthority, number> = {
  sales: 1, work: 2, supervisor: 3, human_administrator: 4,
};

export function authorityRank(value: unknown) {
  return AUTHORITY_RANK[String(value || 'sales') as AgentAuthority] || 0;
}

export function canOverrideAuthority(incoming: unknown, current: unknown) {
  return authorityRank(incoming) >= authorityRank(current);
}

function parseDetails(details: unknown): any {
  if (details && typeof details === 'object') return details;
  try { return JSON.parse(String(details || '{}')); } catch { return {}; }
}

/** Deterministically decide whether one recorded event deserves autonomous supervision. */
export function classifyAgentEvent(eventType: unknown, status: unknown, details?: unknown): SupervisionSignal | null {
  const type = String(eventType || '').toLowerCase();
  const state = String(status || '').toLowerCase();
  const data = parseDetails(details);

  if (type === 'reply_quality_review') {
    return { issue: 'reply_quality_review', severity: 'low', priority: 58, immediateCorrection: false, requiresAiReview: true,
      summary: 'Review the last Sales AI reply against the customer question, verified facts, stated budget, correct model/year, language and guidance.' };
  }
  if (type === 'reply_repeat_guarded' || type === 'repeated_reply' || data.reason === 'repeated_answer') {
    return {
      issue: 'repeated_answer', severity: 'high', priority: 88, immediateCorrection: true, requiresAiReview: false,
      summary: 'Sales AI repeated an already-sent answer; a customer-specific Work correction is required.',
    };
  }
  if (
    ['price_mismatch', 'vehicle_info_mismatch', 'incorrect_vehicle_information'].includes(type)
    || data.issue === 'price_mismatch'
    || data.issue === 'vehicle_info_mismatch'
  ) {
    return {
      issue: 'incorrect_vehicle_information', severity: 'critical', priority: 98, immediateCorrection: true, requiresAiReview: true,
      summary: 'A Sales AI reply may contradict verified vehicle price or specification data.',
    };
  }
  if (type === 'vehicle_year_mismatch' || data.issue === 'vehicle_year_mismatch') {
    return {
      issue: 'incorrect_vehicle_information', severity: 'high', priority: 97, immediateCorrection: true, requiresAiReview: true,
      summary: 'Sales AI listed different model year(s) from the year the customer requested.',
    };
  }
  if (state === 'failed' && ['reply', 'ai_reply', 'work_agent', 'supervisor'].includes(type)) {
    return {
      issue: 'reply_failure', severity: 'high', priority: 90, immediateCorrection: type === 'reply', requiresAiReview: true,
      summary: 'An AI reply or supervision action failed and needs verification.',
    };
  }
  if (type === 'staff_flag' || state === 'needs_staff' || type === 'staff_correction') {
    return {
      issue: 'unresolved_customer_question', severity: 'medium', priority: 74, immediateCorrection: false, requiresAiReview: true,
      summary: 'A customer conversation was flagged for staff or corrected by staff.',
    };
  }
  if (type === 'missed_sales_opportunity' || data.missed_opportunity === true) {
    return {
      issue: 'missed_sales_opportunity', severity: 'high', priority: 84, immediateCorrection: false, requiresAiReview: true,
      summary: 'A high-intent customer interaction may have missed a buying opportunity.',
    };
  }
  if (type === 'agent_failure' || (type.endsWith('_failed') && state !== 'ok')) {
    return {
      issue: 'unexpected_agent_failure', severity: 'high', priority: 86, immediateCorrection: false, requiresAiReview: true,
      summary: 'An agent execution failed and requires Work or Supervisor verification.',
    };
  }
  return null;
}

/**
 * Deterministic check for a clear stock-number price contradiction in a generated reply.
 * It only fires when the same reply names the exact stock and a different USD amount.
 */
export function detectStockPriceContradiction(
  reply: unknown,
  vehicle: { stock_no?: unknown; price_usd?: unknown; brand?: unknown; model?: unknown } | null,
) {
  if (!vehicle || !vehicle.stock_no || !(Number(vehicle.price_usd) > 0)) return null;
  const text = String(reply || '');
  const stock = String(vehicle.stock_no);
  const stockRe = new RegExp(stock.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const amounts = [...text.matchAll(/\$\s*([0-9][0-9,]*(?:\.\d{1,2})?)/g)]
    .map((m) => ({ value: Number(String(m[1]).replace(/,/g, '')), index: Number(m.index || 0) }))
    .filter((a) => Number.isFinite(a.value));
  if (!amounts.length) return null;
  const stockHits = [...text.matchAll(stockRe)].map((m) => Number(m.index || 0) + stock.length / 2);
  if (!stockHits.length) return null;
  // Compare only the amount closest to the named stock. A reply that lists several
  // vehicles legitimately contains several prices - those must never count as a contradiction.
  let closest: { value: number; distance: number } | null = null;
  for (const hit of stockHits) for (const a of amounts) {
    const distance = Math.abs(a.index + 4 - hit);
    if (!closest || distance < closest.distance) closest = { value: a.value, distance };
  }
  if (!closest) return null;
  const expected = Number(vehicle.price_usd);
  if (Math.abs(closest.value - expected) >= 1) return {
    stock_no: stock, expected_price_usd: expected, mentioned_prices: [closest.value],
    vehicle: [vehicle.brand, vehicle.model].filter(Boolean).join(' '),
  };
  return null;
}
/** Deterministic post-reply check: the customer named a model year, the reply named years, none match. */
export function detectRequestedYearMismatch(customerText: unknown, reply: unknown) {
  const years = (value: unknown) => [...new Set([...String(value || '').matchAll(/\b(19[89]\d|20[0-3]\d)\b/g)].map((m) => Number(m[1])))];
  const budgetRanges = /\b(?:between\s+|from\s+)?\$?(?:\d{1,2}(?:,\d{3})|\d{4})\s*(?:-|–|—|\bto\b|\band\b)\s*\$?(?:\d{1,2}(?:,\d{3})|\d{4})\b/gi;
  const requested = years(String(customerText || '').replace(budgetRanges, ' ')); if (!requested.length) return null;
  const mentioned = years(reply); if (!mentioned.length) return null;
  if (mentioned.some((y) => requested.includes(y))) return null;
  return { issue: 'vehicle_year_mismatch', requested_years: requested, mentioned_years: mentioned };
}

export function customerCorrectionForSignal(signal: SupervisionSignal, event: {
  event_id?: number; conversation_id?: number; customer_id?: number; details?: any;
}) {
  const data = parseDetails(event.details);
  if (signal.issue === 'repeated_answer') {
    return {
      body: 'For this customer only: do not repeat the previous answer. Read the latest unanswered question and continue with one new, useful step. If the facts are missing, say what is missing and ask one concise clarifying question.',
      reason: 'Sales AI reply repeated the previous answer.',
      completion: 'Completed after the next customer-relevant Sales AI reply is sent and verified.',
      expiresHours: 24,
    };
  }
  if (signal.issue === 'incorrect_vehicle_information' && Array.isArray(data.requested_years) && data.requested_years.length) {
    return {
      body: `For this customer only: the customer specifically asked about ${data.requested_years.join('/')}. Never present a different model year as if it matches. If the exact year is not listed, say so honestly and offer only real available alternatives with their different years shown. Do not repeat the previous wrong-year list.`,
      reason: 'Sales AI listed the wrong model year versus the customer request.',
      completion: 'Completed after Sales AI handles the next customer-relevant step with the requested year honestly addressed.',
      expiresHours: 24,
    };
  }
  if (signal.issue === 'incorrect_vehicle_information') {
    const stock = data.stock_no || data.vehicle?.stock_no;
    const expected = data.expected_price_usd || data.vehicle?.price_usd;
    return {
      body: `For this customer only: correct the previous vehicle statement${stock ? ` for stock ${stock}` : ''}. Use only the current verified database price, status and specification${expected ? `; the verified price is $${Number(expected).toLocaleString('en-US')}` : ''}. Do not repeat the incorrect value and do not guess any missing field.`,
      reason: 'A possible price or vehicle-information contradiction was recorded.',
      completion: 'Completed after Sales AI uses verified vehicle data in the next relevant reply.',
      expiresHours: 12,
    };
  }
  return null;
}
