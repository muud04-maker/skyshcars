import { db, one, rows } from './db';
import { resolveCustomerCountry } from './customer-location';
import { qualifyOneCustomer } from './customer-qualification';

type Channel = 'whatsapp' | 'facebook' | 'website';
type MsgType = 'text' | 'image' | 'video' | 'audio' | 'document' | 'other';

/** Never persist or display bot tokens, bearer tokens or obvious API secrets pasted into chat. */
export function redactSensitiveText(value: unknown) {
  return String(value == null ? '' : value)
    .replace(/\b\d{8,12}:AA[A-Za-z0-9_-]{30,}\b/g, '[credential removed]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]{20,}/gi, '$1 [credential removed]')
    .replace(/\b(sk|pk|ghp|gho|glpat|xox[baprs])[-_][A-Za-z0-9_-]{20,}\b/gi, '[credential removed]');
}

/** Returns true if we already stored this Meta message (Meta retries webhooks). */
export async function alreadyProcessed(externalMessageId?: string) {
  if (!externalMessageId) return false;
  return !!(await one('SELECT id FROM messages WHERE external_message_id=? LIMIT 1', [externalMessageId]));
}

/** Store an inbound customer message; creates the conversation + customer record on first contact. */
export async function inbound(channel: Channel, externalId: string, text: string,
  externalMessageId?: string, opts: { type?: MsgType; name?: string; mediaRef?: string } = {}) {
  let c: any = await one('SELECT * FROM conversations WHERE channel=? AND external_user_id=? LIMIT 1', [channel, externalId]);
  if (!c) {
    const idCol = channel === 'whatsapp' ? 'whatsapp_id' : 'facebook_psid';
    let cust: any = await one(`SELECT id FROM customers WHERE ${idCol}=? LIMIT 1`, [externalId]);
    if (!cust) {
      const [r]: any = await db().execute(
        `INSERT INTO customers(full_name,phone,${idCol}) VALUES(?,?,?)`,
        [opts.name || null, channel === 'whatsapp' ? '+' + externalId : null, externalId]);
      cust = { id: r.insertId };
    }
    // INSERT IGNORE protects against two simultaneous first messages
    await db().execute(
      'INSERT IGNORE INTO conversations(customer_id,channel,external_user_id,mode,last_message_at) VALUES(?,?,?,?,NOW())',
      [cust.id, channel, externalId, 'ai']);
    c = await one('SELECT * FROM conversations WHERE channel=? AND external_user_id=? LIMIT 1', [channel, externalId]);
  } else {
    await db().execute('UPDATE conversations SET last_message_at=NOW() WHERE id=?', [c.id]);
  }
  text = redactSensitiveText(text);
  const [insertedMessage]: any = await db().execute(
    'INSERT INTO messages(conversation_id,external_message_id,sender,direction,message_type,body,media_url) VALUES(?,?,?,?,?,?,?)',
    [c.id, externalMessageId || null, 'customer', 'inbound', opts.type || 'text', text, opts.mediaRef || null]);
  if (c.customer_id) await resolveCustomerCountry(Number(c.customer_id)).catch(() => null);
  if (c.customer_id) {
    // Evaluate every meaningful inbound message for durable intelligence (source message + confidence are stored).
    try {
      const customerId = Number(c.customer_id);
      const facts = await import('./customer-facts');
      const countries = (await rows<any>('SELECT name FROM countries WHERE active=1')).map((r:any)=>String(r.name));
      const ports = (await rows<any>('SELECT name FROM ports WHERE active=1')).map((r:any)=>String(r.name));
      const found = facts.extractFacts(text, { countries, ports });
      if (found.length) await facts.saveFacts(customerId, found, { source: 'customer_message', sourceMessageId: Number(insertedMessage?.insertId) || null });
    } catch (e) { console.error('INBOUND_FACTS', e); }
    await qualifyOneCustomer(Number(c.customer_id)).catch(() => null);
  }
  if (c.customer_id) await import('./agent-control').then(m=>m.onCustomerNewMessage(Number(c.customer_id),Number(c.id))).catch(()=>null);
  return c;
}

export async function outbound(conversationId: number, sender: 'ai' | 'human' | 'system', text: string, model?: string, opts: { externalId?: string | null; status?: string | null; type?: MsgType; mediaUrl?: string | null; error?: string | null } = {}) {
  text = redactSensitiveText(text);
  const [inserted]: any = await db().execute(
    'INSERT INTO messages(conversation_id,external_message_id,sender,direction,message_type,body,media_url,ai_model,delivery_status,delivery_error) VALUES(?,?,?,?,?,?,?,?,?,?)',
    [conversationId, opts.externalId || null, sender, 'outbound', opts.type || 'text', text, opts.mediaUrl || null, model || null, opts.status || (opts.externalId ? 'sent' : null), opts.error ? String(opts.error).slice(0, 500) : null]);
  await db().execute('UPDATE conversations SET last_message_at=NOW() WHERE id=?', [conversationId]);
  return Number(inserted?.insertId || 0) || null;
}

/** Recent history for the same customer across all of their conversations, oldest first.
 * This preserves context after human takeover, channel reconnects and old conversation rows.
 */
export async function history(conversationId: number, n = 80) {
  const limit=Math.max(1,Math.min(300,n));
  const c:any=await one('SELECT customer_id FROM conversations WHERE id=? LIMIT 1',[conversationId]);
  if(!c?.customer_id){
    const r=await rows<any>(`SELECT sender,body FROM messages WHERE conversation_id=? AND sender IN ('customer','ai','human') AND COALESCE(delivery_status,'')<>'failed' ORDER BY id DESC LIMIT ${limit}`,[conversationId]);
    return r.reverse();
  }
  const r=await rows<any>(`SELECT m.sender,m.body,m.created_at,c.channel,c.id conversation_id
    FROM messages m JOIN conversations c ON c.id=m.conversation_id
    WHERE c.customer_id=? AND m.sender IN ('customer','ai','human') AND COALESCE(m.delivery_status,'')<>'failed'
    ORDER BY m.id DESC LIMIT ${limit}`,[c.customer_id]);
  return r.reverse();
}

