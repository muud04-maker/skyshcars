import { randomBytes } from 'node:crypto';
import { db, one, rows } from './db';
import { buildQuotationPdf } from './quotation-document';
import { getBusinessPolicy, paymentPolicyAnswer } from './business-policy';
import { sendWhatsAppDocument } from './meta';
import { outbound } from './conversations';
import { agentEvent } from './agent-events';
import { SITE_URL } from './site';
import type { ComposeOut } from './ai-rules/engine-core';

let schemaReady: Promise<void> | null = null;
export function ensureQuotationSchema() {
  return (schemaReady ??= (async () => {
    await db().execute(`CREATE TABLE IF NOT EXISTS quotation_documents (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      conversation_id BIGINT UNSIGNED NOT NULL,
      customer_id BIGINT UNSIGNED NULL,
      vehicle_id BIGINT UNSIGNED NOT NULL,
      inbound_id BIGINT UNSIGNED NOT NULL,
      quote_ref VARCHAR(64) NOT NULL UNIQUE,
      customer_name VARCHAR(191) NULL,
      phone VARCHAR(64) NULL,
      destination VARCHAR(191) NULL,
      payment_text TEXT NULL,
      price_usd DECIMAL(12,2) NULL,
      shipping_min DECIMAL(12,2) NULL,
      shipping_max DECIMAL(12,2) NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      meta_message_id VARCHAR(191) NULL,
      error_text TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_quote_conv_inbound_vehicle (conversation_id,inbound_id,vehicle_id),
      INDEX ix_quote_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(() => null);
  })().catch(e => { schemaReady = null; throw e; }));
}
const plain = (v: any) => {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (Array.isArray(v)) return v.map(plain).filter(Boolean).join(', ');
  if (typeof v === 'object') return Object.values(v).map(plain).filter(Boolean).join(', ');
  return String(v);
};
function day(d: Date) { return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); }

/**
 * Supervisor-approved automatic quotation dispatch.
 * Fires only after a successful Sales reply when the thread has: customer name + phone +
 * destination + an available exact vehicle with a positive verified USD price. Payment terms
 * come from the approved current business policy. Never fires for staff-review drafts.
 */
export async function maybeSendQuotationAfterReply(conversationId: number, inboundId: number, d: ComposeOut, replyText?: string) {
  let insertedId = 0;
  try {
    if (d?.needsStaff || d?.reviewBlock) return { sent: false, reason: 'not-approved-for-auto-send' };
    await ensureQuotationSchema();
    const info: any = await one(`SELECT c.id,c.channel,c.external_user_id,c.customer_id,cu.full_name,cu.phone,s.slots,s.current_vehicle_id
      FROM conversations c JOIN customers cu ON cu.id=c.customer_id LEFT JOIN conversation_state s ON s.conversation_id=c.id
      WHERE c.id=? LIMIT 1`, [conversationId]).catch(() => null);
    if (!info || info.channel !== 'whatsapp') return { sent: false, reason: 'not-whatsapp' };
    const slots = typeof info.slots === 'string' ? JSON.parse(info.slots || '{}') : (info.slots || {});
    const name = plain(info.full_name);
    const phone = plain(info.phone || info.external_user_id);
    let destination = plain(slots.destination || slots.destination_country || slots.destination_port);
    if (!destination) {
      try { const f:any = await one("SELECT fact_value FROM customer_facts WHERE customer_id=? AND active=1 AND fact_key IN ('destination_country','destination_port') ORDER BY id DESC LIMIT 1",[info.customer_id]); destination = plain(f?.fact_value); } catch {}
    }
    const vehicleId = Number(d?.vehicleId || 0);
    if (!name || !phone || !destination || !vehicleId) return { sent: false, reason: 'missing-required-quote-fields-or-no-vehicle-in-this-reply' };
    const v: any = await one("SELECT id,stock_no,model_year,brand,model,engine,color,category,price_usd,status FROM vehicles WHERE id=? AND status='available' LIMIT 1", [vehicleId]);
    if (!v || !(Number(v.price_usd) > 0)) return { sent: false, reason: 'vehicle-not-available-or-unpriced' };
    const qual: any = await one('SELECT score,wants_to_buy FROM customer_qualifications WHERE customer_id=? LIMIT 1', [info.customer_id]).catch(() => null);
    if (!qual || Number(qual.wants_to_buy) !== 1 || Number(qual.score) < 70) return { sent: false, reason: 'not-a-high-intent-buyer-requesting-quote' };
    const previous: any = await one("SELECT id FROM quotation_documents WHERE conversation_id=? AND vehicle_id=? AND status IN ('pending','sent') AND created_at>=NOW()-INTERVAL 1 DAY LIMIT 1", [conversationId, vehicleId]);
    if (previous) return { sent: false, reason: 'quote-already-sent-for-this-vehicle-today' };
    // Safety (23 Dec): a composed reply can carry a stale vehicle label. Only auto-send if this exact reply
    // names the same model/stock AND the customer has shown a quote/price/order intent in the last 45 minutes.
    if (replyText !== undefined) {
      const low = String(replyText || '').toLowerCase();
      const model = String(v.model || '').toLowerCase().trim();
      const stock = String(v.stock_no || '').toLowerCase().trim();
      const namesThisVehicle = (!!stock && low.includes(stock)) || (model.length >= 3 && low.includes(model));
      const negative = /\b(?:don'?t|do not|doesn'?t|does not)\s+have\b|not\s+(?:available|in stock|listed)|no exact photos|unavailable|sold out/i.test(low);
      if (!namesThisVehicle || negative) return { sent: false, reason: 'reply-does-not-name-this-vehicle-positively' };
      const recentIn: any[] = await rows<any>("SELECT body FROM messages WHERE conversation_id=? AND sender='customer' AND direction='inbound' AND created_at>=NOW()-INTERVAL 45 MINUTE", [conversationId]).catch(() => []);
      const quoteWords = /quote|quotation|devis|presupuesto|cotizaci[oó]n|or[cç]amento|\u0639\u0631\u0636 \u0633\u0639\u0631|\u62a5\u4ef7|\u898b\u7a4d/i;
      if (!recentIn.some((m:any) => quoteWords.test(String(m.body || '')))) return { sent: false, reason: 'no-recent-quote-intent' };
    }
    const policy = await getBusinessPolicy();
    const isMoto = String(v.category || '').toLowerCase() === 'motorcycle';
    const shipMin = isMoto ? policy.shipping.motorcycle_min : policy.shipping.car_min;
    const shipMax = isMoto ? policy.shipping.motorcycle_max : policy.shipping.car_max;
    const now = new Date(); const until = new Date(now.getTime() + 7 * 86400000);
    const ref = 'SC-Q-' + now.toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(conversationId).padStart(4, '0') + '-' + randomBytes(2).toString('hex').toUpperCase();
    let approvalRun = 0;
    try {
      const ac = await import('./agent-control');
      const qt = 'QUOTATION PDF FINAL APPROVAL. Customer explicitly asked for a quotation. Qualified buyer: wants_to_buy=1, score=' + String(qual.score) + '. Customer: ' + name + '; phone ' + phone + '; destination ' + destination + '; exact vehicle: ' + [v.model_year,v.brand,v.model].filter(Boolean).join(' ') + ', stock ' + (v.stock_no||v.id) + '; USD price ' + Number(v.price_usd) + '; indicative shipping ' + shipMin + '-' + shipMax + '. All required fields are present and the customer asked for a quote. Check the thread context and consistency. Start your report exactly with APPROVED or REJECTED. Only approve an explicit customer quotation request for this exact vehicle, price and destination.';
      approvalRun = await ac.runAgent('supervisor', qt, 'quotation-final-approval');
      const run: any = await one('SELECT status,report FROM agent_control_runs WHERE id=? LIMIT 1', [approvalRun]);
      if (run?.status !== 'success' || !/^\s*APPROVED\b/i.test(String(run.report||''))) return { sent: false, reason: 'supervisor-not-approved', approvalRun };
    } catch (e:any) { return { sent: false, reason: 'supervisor-approval-error: '+String(e?.message||e).slice(0,200) }; }
    const payment = paymentPolicyAnswer(policy);
    const [ins]: any = await db().execute(`INSERT INTO quotation_documents
      (conversation_id,customer_id,vehicle_id,inbound_id,quote_ref,customer_name,phone,destination,payment_text,price_usd,shipping_min,shipping_max,status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'pending')`,
      [conversationId, info.customer_id || null, vehicleId, inboundId, ref, name, phone, destination, payment, Number(v.price_usd), shipMin, shipMax]);
    insertedId = Number(ins.insertId || 0);
    let photoUrl: string | null = null;
    try { const ex:any = await import('./exact-photos'); const ph = await ex.whatsappPhotosForVehicle(vehicleId, 1); if (ph?.[0]?.url) photoUrl = new URL(String(ph[0].url), SITE_URL).toString(); } catch {}
    const bytes = await buildQuotationPdf({quoteRef:ref, issued:day(now), validUntil:day(until), customerName:name, phone, destination, payment, price:Number(v.price_usd), shippingMin:shipMin, shippingMax:shipMax, vehicle:{...v,url:SITE_URL+'/vehicles/'+v.id}, photoUrl});
    const filename = 'Sky_Cars_Quotation_'+ref+'.pdf';
    const caption = 'Your Sky Cars quotation '+ref+' for '+(v.model_year||'')+' '+(v.brand||'')+' '+(v.model||'')+' (Stock '+(v.stock_no||v.id)+'): '+Number(v.price_usd).toLocaleString('en-US')+' USD. Valid 7 days. Reply here to confirm your delivery details.';
    const metaId = await sendWhatsAppDocument(String(info.external_user_id || phone), bytes, filename, caption);
    await db().execute('UPDATE quotation_documents SET status=\'sent\',meta_message_id=? WHERE id=?', [metaId, insertedId]).catch(() => null);
    await outbound(conversationId, 'ai', 'Quotation PDF sent: '+filename+' ('+ref+')', 'supervisor-quotation', { type: 'document', externalId: metaId, status: 'sent' }).catch(() => null);
    await agentEvent(conversationId, null, 'quotation_pdf_sent', 'ok', {quote_ref:ref,vehicle_id:vehicleId,price:Number(v.price_usd),destination,meta_message_id:metaId,approved_by:'supervisor-ai',approval_run:approvalRun}).catch(() => null);
    return { sent: true, quoteRef: ref, metaId };
  } catch (e: any) {
    const msg = String(e?.response?.data?.error?.message || e?.message || e).slice(0, 500);
    try { if (insertedId) await db().execute("UPDATE quotation_documents SET status='failed',error_text=? WHERE id=?", [msg, insertedId]); await agentEvent(conversationId, null, 'quotation_pdf_failed', 'failed', { error: msg }); } catch {}
    return { sent: false, reason: msg };
  }
}
