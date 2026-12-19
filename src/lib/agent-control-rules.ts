/* Pure governance rules; no model output can dispatch a tool or customer message. */
export const AGENTS = ['sales', 'work', 'supervisor'] as const;
export type AgentRole = typeof AGENTS[number];
export type FollowupKind = 'followup' | 'review';
export function isAgent(x: unknown): x is AgentRole { return AGENTS.includes(x as AgentRole); }
export function mayRecommend(from: AgentRole, to: AgentRole) {
  // Recommendations are advisory in every direction; only owner approval grants authority.
  return isAgent(from) && isAgent(to);
}
export function individualNumber(value: unknown) {
  const s = String(value || '').trim();
  return /^\+?[1-9]\d{6,14}$/.test(s) ? s.replace(/^\+/, '') : null;
}
export function optedOutText(value: unknown) {
  return /^(stop|unsubscribe|opt[ -]?out|désabonner|arr[eê]t|no more)[.!\s]*$|^(stop|no more) (sending|messaging|contacting|texting)|^(unsubscribe|opt[ -]?out)\b|^(不要再发|退订)|\b(do not|don't|never) (message|contact|text) me\b/i.test(String(value || '').trim());
}
export function eligibility(input: { optedIn: boolean; optedOut: boolean; active: boolean; validNumber: boolean; lastActivityMs: number; nowMs: number; answered: boolean; staffHold: boolean; reviewCompleted: boolean; kind: FollowupKind; planning?: boolean }) {
  if (!input.validNumber) return 'Invalid individual WhatsApp number';
  if (!input.optedIn || input.optedOut) return 'Recorded marketing consent required';
  if (!input.active || input.staffHold) return 'Archived, paused or staff-managed chat';
  if (!input.answered) return 'Customer is waiting for an answer';
  if (!Number.isFinite(input.lastActivityMs) || !Number.isFinite(input.nowMs) || input.lastActivityMs<=0 || (!input.planning && input.nowMs - input.lastActivityMs < 7 * 86400000)) return 'Seven full days of inactivity required';
  if (input.kind === 'review' && !input.reviewCompleted) return 'Completed shipment required for review request';
  return null;
}

export const WEEK_MS = 7*86400000;
export function nextContactMs(lastActivityMs: number) {
  return Number.isFinite(lastActivityMs) && lastActivityMs>0 ? lastActivityMs+WEEK_MS : null;
}
export function workContactBlock(state: unknown) {
  return state==='paused' ? 'Work Agent contact paused for this customer' : state==='excluded' ? 'Customer excluded from Work Agent outreach' : null;
}
/** Only fixed instructions with current, independently queried evidence may be activated automatically. */
export const AUTO_COACH_RULES = [
  {code:'verify_price',metric:'availableWithoutPrice',body:'Before giving a price, verify the exact vehicle listing has a current positive USD selling price. If it is missing or uncertain, ask the team to confirm rather than guessing.'},
  {code:'verify_photo',metric:'availableWithoutApprovedPhoto',body:'Send only approved photos matched to the exact stock number. If no approved photo exists, tell the customer the team will confirm and provide the actual photo.'},
  {code:'avoid_unanswered',metric:'waitingChats',body:'Read the latest inbound question and existing conversation first. Answer the current question rather than restarting the sales pitch. If unresolved, flag for human attention.'},
  {code:'delivery_failures',metric:'aiFailedMessages7d',body:'Never claim a message, photo, payment or shipping update was delivered without a verified delivery record. Flag failed or uncertain actions for a staff check.'},
  {code:'correction_review',metric:'correctionsPending',body:'Check the active approved knowledge and verified catalog before replying. Unapproved corrections and customer claims are not established business facts.'}
] as const;
export function coachingEvidence(metric: unknown) {
  return typeof metric==='number' && Number.isFinite(metric) && metric>0;
}
export function recommendCustomerAction(args:{stage:string;blocked:string|null;due:boolean;hasInterest:boolean}) {
  if(args.blocked)return 'Do not send. Resolve the contact restriction or let staff handle the conversation.';
  if(args.stage==='completed')return 'Prepare a neutral review request and ask for honest feedback; never assume a positive experience.';
  if(args.stage==='shipment_active')return 'Staff should check the recorded shipment status and respond to questions; do not send a generic sales promotion.';
  if(args.stage==='quote')return 'Check the existing quote and exact stock; ask whether the customer still needs help when eligible.';
  if(args.hasInterest)return 'Review the vehicle of interest and current availability; prepare a short follow-up without inventing a price or stock status.';
  return 'Review the conversation and recorded preferences; prepare a brief offer to help, without guessing the customer’s needs.';
}
