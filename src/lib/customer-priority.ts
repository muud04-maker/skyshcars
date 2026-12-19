/*
  Deterministic purchase-priority scoring from the customer's complete recorded history.
  It is an operational ranking, not a claim to know private thoughts. No model call is required.
*/

export type PriorityBand = 'hot' | 'warm' | 'nurture' | 'not_buying' | 'do_not_contact';

export type PriorityInput = {
  messages?: Array<{ body?: unknown; sender?: unknown; direction?: unknown; created_at?: unknown }>;
  facts?: Record<string, unknown>;
  quotes?: Array<{ status?: unknown; created_at?: unknown; quoted_total_usd?: unknown }>;
  currentVehicle?: boolean;
  hasCompletedShipment?: boolean;
  activeShipment?: boolean;
  needsReply?: boolean;
  marketingOptOut?: boolean;
  staffHold?: boolean;
  lastContact?: unknown;
  now?: number;
};

export type PurchasePriority = {
  score: number;
  band: PriorityBand;
  label: string;
  wantsToBuy: boolean;
  doNotContact: boolean;
  signals: string[];
  summary: string;
  nextAction: string;
};

const HIGH = [
  /\b(ready to buy|want to buy|wanna buy|will buy|i will take it|buy this|buy now|place (an |the )?order|make (an |the )?order)\b/i,
  /\b(pay(ment)?|bank details|invoice|proforma|receipt|deposit|transfer|send (me )?the (payment|invoice))\b/i,
  /\b(reserve|book it|hold it for me|lock this|confirm this (car|vehicle|motorcycle|unit))\b/i,
];
const WARM = [
  /\b(final price|best price|last price|total price|shipping cost|how much|quote|quotation)\b/i,
  /\b(available|availability|in stock|ready for shipping|delivery time|when can you ship)\b/i,
  /\b(send (me )?(more )?photos|real photos|video|inspect|vin|chassis|engine number)\b/i,
  /\b(i need|i am looking for|i'm looking for|can you find|source for me)\b/i,
];
const LOW = [
  /\b(just looking|only looking|window shopping|maybe later|not now|not ready|next year|someday)\b/i,
  /\b(too expensive|not interested|no thanks|no thank you|not buying|only checking)\b/i,
  /\b(i already bought|bought one|found another|deal is done)\b/i,
];
const OPT_OUT = /\b(stop|unsubscribe|opt[ -]?out|do not (contact|message|text) me|don't (contact|message|text) me|no more messages)\b/i;

function textOf(message: any) {
  return String(message?.body == null ? '' : message.body);
}
function timeOf(value: unknown) {
  const parsed = value instanceof Date ? value.getTime() : (() => {
    const raw = String(value || '').replace(' ', 'T');
    return raw ? Date.parse(raw) : 0;
  })();
  return Number.isFinite(parsed) ? parsed : 0;
}

export function scorePurchasePotential(input: PriorityInput): PurchasePriority {
  const messages = Array.isArray(input.messages) ? input.messages : [];
  const inbound = messages.filter(m => String(m?.sender || '') === 'customer' || String(m?.direction || '') === 'inbound');
  const recentText = inbound.slice(-40).map(textOf).join('\n');
  const allText = inbound.map(textOf).join('\n');
  const facts = input.facts || {};
  const quotes = Array.isArray(input.quotes) ? input.quotes : [];
  const doNotContact = !!input.marketingOptOut || OPT_OUT.test(recentText.slice(-1200));
  if (doNotContact) {
    return {
      score: 0, band: 'do_not_contact', label: 'Do not contact', wantsToBuy: false, doNotContact: true,
      signals: ['explicit opt-out or recorded marketing restriction'],
      summary: 'Do not send outreach; keep history available for staff handling.',
      nextAction: 'Respect the contact restriction. Staff may reply only to a genuine inbound support request.',
    };
  }

  const signals: string[] = [];
  const add = (points: number, reason: string) => {
    pointsOut += points;
    if (reason && !signals.includes(reason)) signals.push(reason);
  };
  let pointsOut = 8;

  const highHits = HIGH.filter(re => re.test(allText)).length;
  const warmHits = WARM.filter(re => re.test(allText)).length;
  const lowHits = LOW.filter(re => re.test(allText)).length;
  if (highHits) add(Math.min(42, 20 + highHits * 11), 'explicit buying/payment/order language');
  if (warmHits) add(Math.min(30, 8 + warmHits * 7), 'price, availability, photos or delivery questions');
  if (input.currentVehicle || /https?:\/\/|\bstock\s*(number|no)?\b|\bsc[- ]?\d+/i.test(allText)) add(13, 'specific vehicle interest recorded');
  if (/\b(destination|port|ship|shipping|deliver|freight|clearance|customs)\b/i.test(allText) || facts.destination_country) add(9, 'destination or shipping requirement recorded');
  if (facts.preferred_brand || facts.preferred_model || facts.preferred_category || facts.budget_max) add(8, 'vehicle preference or budget recorded');
  if (facts.purchase_intent === 'high') add(24, 'customer memory marks high purchase intent');
  if (facts.purchase_intent === 'low') add(-27, 'customer memory marks low purchase intent');

  if (quotes.some(q => ['accepted', 'quoted', 'reviewing'].includes(String(q.status || '').toLowerCase()))) {
    add(24, 'quote or review already progressed');
  } else if (quotes.length) add(13, 'quote record exists');
  if (input.activeShipment) add(16, 'active shipment/order engagement');
  if (input.hasCompletedShipment) add(-18, 'completed shipment; current sales intent is less likely');
  if (input.needsReply) add(11, 'customer has an unanswered message');
  if (input.staffHold) add(-8, 'staff attention or hold is active');

  const last = timeOf(input.lastContact) || Math.max(0, ...messages.slice(-10).map(m => timeOf(m.created_at)));
  const ageDays = last > 0 ? Math.max(0, ((Number(input.now) || Date.now()) - last) / 86400000) : 999;
  if (ageDays <= 7) add(13, 'contact within the last 7 days');
  else if (ageDays <= 30) add(7, 'contact within the last 30 days');
  else if (ageDays <= 90) add(2, 'contact within the last 90 days');
  else if (ageDays > 180) add(-12, 'no recorded contact for over 180 days');
  if (inbound.length >= 10) add(6, 'substantial conversation history');
  else if (inbound.length <= 1) add(-4, 'very limited conversation history');
  if (lowHits) add(-Math.min(42, 16 + lowHits * 11), 'browsing, delay or not-interested language');

  const score = Math.max(0, Math.min(100, Math.round(pointsOut)));
  const band: PriorityBand = score >= 75 ? 'hot' : score >= 50 ? 'warm' : score >= 30 ? 'nurture' : 'not_buying';
  const label = band === 'hot' ? 'High purchase likelihood' : band === 'warm' ? 'Warm buyer' : band === 'nurture' ? 'Needs nurturing' : 'Not buying now';
  const wantsToBuy = band === 'hot' || band === 'warm';
  const summary = signals.length ? `${label}: ${signals.slice(0, 4).join('; ')}.` : `${label}: no strong buying signal is recorded yet.`;
  const nextAction = band === 'hot'
    ? 'Work Agent review first; if verified and send rules pass, Supervisor auto-approval can prepare the approved message.'
    : band === 'warm'
      ? 'Sales AI should clarify the exact vehicle, destination, budget and timing before follow-up.'
      : band === 'nurture'
        ? 'Keep in the customer list; do not spend paid AI calls until a new buying signal appears.'
        : 'No proactive outreach recommended. Staff may review if a new inbound message arrives.';
  return { score, band, label, wantsToBuy, doNotContact: false, signals, summary, nextAction };
}
