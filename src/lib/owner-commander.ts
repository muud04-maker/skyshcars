/*
  Dr Mohamud Bashir (verified contact, phone +8618587586441) is the owner's delegate for
  sales instructions.  His normal verified contact traffic continues through the inventory
  import path.  When he gives an explicit sales/ads/supervisor instruction we also copy it
  to all three agents as a persistent human-administrator command, so Sales, Work and
  Supervisor recognise it immediately and on later replies.
*/
import { createGuidance } from './agent-control';

export const DR_MOHAMUD_PHONE = '8618587586441';

export function normalizeWhatsAppPhone(phone: unknown) {
  return String(phone || '').replace(/\D+/g, '');
}

export function isDrMohamudPhone(phone: unknown) {
  const p = normalizeWhatsAppPhone(phone);
  return p.length >= 9 && p.endsWith(DR_MOHAMUD_PHONE);
}

/** An explicit instruction to the team, not just an advert/description with a price. */
export function isDrMohamudCommand(text: unknown) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length < 20) return false;
  return /\b(we(?:'re| are)?\s+running\s+(?:this|these|the)\s+(?:two\s+)?(?:ads?|campaign)|run\s+(?:this|these|the)\s+(?:two\s+)?(?:ads?|campaign)|supervisor\s+(?:should|must|will)|(?:ai\s+)?sales\s+and\s+work\b.{0,60}(?:remember|should|must)|tell\s+(?:the\s+)?(?:sales|work|supervisor)|(?:sales|work|supervisor)\s+(?:should|must)\s+(?:remember|know|use|follow))\b/i.test(s);
}

export function drMohamudCommandBody(text: unknown) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return ('Dr Mohamud Bashir (owner-level WhatsApp command): ' + s).slice(0, 1000);
}

export async function recordDrMohamudCommand(input: {
  phone: unknown; text: unknown; conversationId?: number | null; messageId?: number | null; externalMessageId?: string | null;
}) {
  if (!isDrMohamudPhone(input.phone)) return { recorded: false as const, reason: 'not_dr_mohamud' };
  if (!isDrMohamudCommand(input.text)) return { recorded: false as const, reason: 'not_an_owner_command' };
  const body = drMohamudCommandBody(input.text);
  const evidence = String(input.text || '').replace(/\s+/g, ' ').trim().slice(0, 900);
  const keys = input.externalMessageId || input.messageId || Date.now();
  const ids: number[] = [];
  for (const target of ['sales', 'work', 'supervisor'] as const) {
    const id = await createGuidance('owner', target, body, evidence, 'dr_mohamud_whatsapp', true, {
      commandKey: `dr-mohamud:${keys}:${target}`,
      scopeType: 'global',
      priority: 95,
      persistent: true,
      reason: 'Verified owner-level sales instruction from Dr Mohamud Bashir on WhatsApp.',
      kind: 'owner_command',
    });
    ids.push(id);
  }
  return { recorded: true as const, ids, targets: ['sales', 'work', 'supervisor'] };
}
