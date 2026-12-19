/*
  Public website messaging. Creates or reuses a single customer/conversation thread, links a
  returning visitor to an existing customer when their phone matches, stores the message in the
  same messages table as WhatsApp, and lets the existing Sales AI reply through the same engine.
*/
import { createHash } from 'crypto';
import { db, one, rows } from './db';
import { redactSensitiveText } from './conversations';
import { countryFromPhone, ensureCustomerLocationSchema, saveCustomerCountry } from './customer-location';
import { countryForRequest } from './visitor-analytics';
import { qualifyOneCustomer } from './customer-qualification';

let ready: Promise<void> | null = null;
export function ensureWebsiteChatSchema() {
  if (!ready) ready = (async () => {
    await ensureCustomerLocationSchema();
    await db().execute(`CREATE TABLE IF NOT EXISTS website_chat_sessions (
      visitor_hash CHAR(64) PRIMARY KEY,
      customer_id BIGINT UNSIGNED NOT NULL,
      conversation_id BIGINT UNSIGNED NOT NULL,
      country VARCHAR(120) NULL,
      country_source VARCHAR(40) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_website_chat_customer(customer_id),
      INDEX idx_website_chat_conversation(conversation_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e => { ready = null; throw e; });
  return ready;
}

export function validChatToken(value: unknown) {
  return /^[A-Za-z0-9_-]{24,120}$/.test(String(value || '').trim());
}

function tokenHash(token: string) {
  const salt = process.env.VISITOR_HASH_SECRET || process.env.AUTH_SECRET || 'skycars-website-chat-v1';
  return createHash('sha256').update(`${salt}:${token}`).digest('hex');
}

function clean(value: unknown, max: number) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function phoneDigits(value: unknown) {
  const text = clean(value, 40);
  const digits = text.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits : '';
}

async function resolveWebsiteCountry(req: Request, phone: string) {
  const fromPhone = countryFromPhone(phone);
  if (fromPhone) return fromPhone;
  const geo = await countryForRequest(req).catch(() => ({ code: null, name: null, source: 'unknown' }));
  if (geo.name || geo.code) {
    return { country: geo.name || geo.code || 'Unknown', code: geo.code, source: geo.source || 'request_location', confidence: 0.9 };
  }
  return { country: 'Unknown', code: null, source: 'unresolved', confidence: 0 };
}

export async function websiteChatInbound(req: Request, input: any) {
  await ensureWebsiteChatSchema();
  const token = clean(input?.token, 120);
  const message = clean(input?.message, 3000);
  const name = clean(input?.name, 120);
  const phoneInput = clean(input?.phone, 40);
  const phone = phoneDigits(phoneInput);
  if (!validChatToken(token)) throw new Error('Invalid chat session');
  if (!message) throw new Error('Write a message first');

  const hash = tokenHash(token);
  let session = await one<any>('SELECT * FROM website_chat_sessions WHERE visitor_hash=? LIMIT 1', [hash]);
  const normalizedPhone = phone ? `+${phone}` : '';
  const matched = phone
    ? await one<any>(`SELECT id,full_name,phone,whatsapp_id,country,country_source FROM customers
        WHERE REPLACE(REPLACE(REPLACE(COALESCE(phone,''),'+',''),' ',''),'-','')=?
           OR REPLACE(REPLACE(COALESCE(whatsapp_id,''),'+',''),' ','')=? LIMIT 1`, [phone, phone]).catch(() => null)
    : null;
  const country = await resolveWebsiteCountry(req, phone);
  let customerId = matched?.id ? Number(matched.id) : session?.customer_id ? Number(session.customer_id) : 0;

  if (matched?.id) {
    await db().execute(`UPDATE customers SET full_name=COALESCE(NULLIF(full_name,''),?),phone=COALESCE(NULLIF(phone,''),?),
      country=CASE WHEN TRIM(COALESCE(country,''))='' OR country='Unknown' THEN ? ELSE country END,
      country_source=CASE WHEN country_source IS NULL OR country_source IN ('','unresolved') THEN ? ELSE country_source END,
      country_confidence=CASE WHEN country_source IS NULL OR country_source IN ('','unresolved') THEN ? ELSE country_confidence END
      WHERE id=?`, [name || null, normalizedPhone || null, country.country, country.source, country.confidence, customerId]).catch(() => null);
  } else if (!customerId) {
    const [created]: any = await db().execute(`INSERT INTO customers(full_name,phone,country,country_source,country_confidence)
      VALUES(?,?,?,?,?)`, [name || null, normalizedPhone || null, country.country, country.source, country.confidence]);
    customerId = Number(created.insertId);
  } else {
    await db().execute(`UPDATE customers SET full_name=COALESCE(NULLIF(full_name,''),?),phone=COALESCE(NULLIF(phone,''),?),
      country=CASE WHEN TRIM(COALESCE(country,''))='' OR country='Unknown' THEN ? ELSE country END,
      country_source=CASE WHEN country_source IS NULL OR country_source IN ('','unresolved') THEN ? ELSE country_source END,
      country_confidence=CASE WHEN country_source IS NULL OR country_source IN ('','unresolved') THEN ? ELSE country_confidence END
      WHERE id=?`, [name || null, normalizedPhone || null, country.country, country.source, country.confidence, customerId]).catch(() => null);
  }

  const externalId = `web:${hash}`;
  if (!session) {
    let conversation = await one<any>("SELECT * FROM conversations WHERE channel='website' AND external_user_id=? LIMIT 1", [externalId]);
    if (!conversation) {
      const [created]: any = await db().execute(
        "INSERT INTO conversations(customer_id,channel,external_user_id,mode,last_message_at) VALUES(?,?,?,?,NOW())",
        [customerId, 'website', externalId, 'ai']);
      conversation = { id: created.insertId };
    } else if (matched?.id && Number(conversation.customer_id) !== customerId) {
      await db().execute('UPDATE conversations SET customer_id=? WHERE id=?', [customerId, conversation.id]);
    }
    await db().execute(`INSERT INTO website_chat_sessions(visitor_hash,customer_id,conversation_id,country,country_source)
      VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE customer_id=VALUES(customer_id),conversation_id=VALUES(conversation_id),
      country=VALUES(country),country_source=VALUES(country_source)`,
      [hash, customerId, conversation.id, country.country, country.source]);
    session = await one<any>('SELECT * FROM website_chat_sessions WHERE visitor_hash=? LIMIT 1', [hash]);
  } else if (matched?.id && Number(session.customer_id) !== customerId) {
    await db().execute('UPDATE conversations SET customer_id=? WHERE id=?', [customerId, session.conversation_id]);
    await db().execute('UPDATE website_chat_sessions SET customer_id=? WHERE visitor_hash=?', [customerId, hash]);
    session.customer_id = customerId;
  }

  const conversationId = Number(session.conversation_id);
  const stored = redactSensitiveText(message);
  await db().execute(
    'INSERT INTO messages(conversation_id,sender,direction,message_type,body) VALUES(?,?,?,?,?)',
    [conversationId, 'customer', 'inbound', 'text', stored]);
  await db().execute("UPDATE conversations SET customer_id=?,mode=CASE WHEN mode='human' THEN 'both' ELSE mode END,last_message_at=NOW() WHERE id=?",
    [customerId, conversationId]);
  await db().execute('UPDATE website_chat_sessions SET customer_id=?,last_seen=NOW() WHERE visitor_hash=?', [customerId, hash]);
  await saveCustomerCountry(customerId, country).catch(() => null);
  await qualifyOneCustomer(customerId).catch(() => null);
  return { conversationId, customerId, country: country.country, message: stored };
}

export async function websiteChatHistory(token: string, limit = 100) {
  await ensureWebsiteChatSchema();
  if (!validChatToken(token)) return { messages: [], country: 'Unknown' };
  const hash = tokenHash(token);
  const session = await one<any>(`SELECT s.*,c.country customer_country,c.full_name,c.phone
    FROM website_chat_sessions s JOIN customers c ON c.id=s.customer_id WHERE s.visitor_hash=? LIMIT 1`, [hash]);
  if (!session) return { messages: [], country: 'Unknown' };
  const list = await rows<any>(`SELECT id,sender,direction,message_type,body,media_url,delivery_status,created_at
    FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT ${Math.max(1, Math.min(200, Number(limit) || 100))}`, [Number(session.conversation_id)]);
  return {
    conversation_id: Number(session.conversation_id),
    customer_id: Number(session.customer_id),
    country: session.customer_country || session.country || 'Unknown',
    messages: list.reverse().map(m => ({ ...m, body: redactSensitiveText(m.body) })),
  };
}

export async function websiteChatReply(conversationId: number) {
  const { runReplyEngine } = await import('./sales-engine');
  const result = await runReplyEngine(conversationId, { trigger: 'manual', force: true }).catch((e: any) => ({ status: 'failed', reason: String(e?.message || e) }));
  return result;
}
