// Confidence-based internal consultation gate. Pure and testable — no network or DB.
export type ConsultationAssessment = { confidence: number; consult: boolean; reasons: string[] };

/**
 * Sales AI answers ordinary verified turns directly. Only turns with deterministic
 * safety/uncertainty signals fall below the consultation threshold. The number
 * is a triage confidence, not a statistical probability.
 */
export function assessConsultation(input: {
  issues?: string[];
  needsStaff?: string | null;
  hasDraft?: boolean;
  words?: string;
}): ConsultationAssessment {
  const issues = Array.isArray(input.issues) ? input.issues.filter(Boolean) : [];
  const reasons: string[] = [];
  let confidence = 95;
  if (issues.length) {
    confidence -= Math.min(60, 30 * issues.length);
    reasons.push('deterministic check: ' + issues.join(', '));
  }
  if (input.needsStaff) {
    confidence -= 40;
    reasons.push('Sales flagged: ' + String(input.needsStaff).slice(0, 120));
  }
  if (input.hasDraft === false) {
    confidence -= 60;
    reasons.push('no customer-facing draft');
  }
  if (input.words && /\b(?:complaint|refund|scam|fraud|wrong|angry|disappointed|lawyer)\b|شكوى|استرجاع/i.test(String(input.words))) {
    confidence -= 25;
    reasons.push('complaint/dispute wording');
  }
  confidence = Math.max(0, Math.min(100, Math.round(confidence)));
  return { confidence, consult: confidence < 70, reasons };
}

/** A bounded, customer-facing replacement proposed by a consulting reviewer. */
export function usableConsultantReply(value: unknown, max = 1800): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text && text.length <= max && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text) ? text : '';
}
