export const NEGOTIATION_POLICY_TEXT = [
  'OWNER-APPROVED NEGOTIATION / LAST-PRICE POLICY (effective 2026-12-20):',
  '- When a customer asks for a discount, best price, last price, or negotiates on a specific available vehicle, you may offer ONE discount of up to USD 100 off that vehicle\'s listed USD price.',
  '- Never offer more than USD 100 off the vehicle price. Never discount shipping, clearance, documents, inspection or any other fee. Never change the website/database price.',
  '- Use this only after a genuine negotiation request; do not advertise a discount unprompted.',
  '- Offer it naturally and confidently as a closing tool. After offering, say clearly this is your final/last price for that vehicle. If the customer pushes for more, hold that final price and offer alternatives or added value instead of reducing again.',
  '- If you have already offered a discount or quoted a final price in this conversation, do not lower the price again on the same vehicle.',
  '- Only use this when the vehicle and its USD price are verified in the conversation/database. For anything beyond this authority (more than $100, other fees, multiple units, other payment terms), the team must confirm.'
].join('\n');
export function negotiationPolicyNote() { return NEGOTIATION_POLICY_TEXT; }

export function isNegotiationQuestion(text: string): boolean {
  return /\b(discount|discounts|last\s*price|final\s*price|best\s*price|best\s*offer|lowest\s*price|lowest\s*offer|negotiat\w*|reduce\s+(?:the\s+)?price|price\s+reduction|too\s+expensive|cheaper|punguzo|descuento|remise|r[ée]duction)\b/i.test(String(text || ''));
}
