/*
  Persistent customer qualification for the Work Agent candidate list.
  Full recorded customer history is evaluated deterministically; no paid AI call is made.
*/
import { db, one, rows } from './db';
import { scorePurchasePotential, type PurchasePriority } from './customer-priority';
import { refreshAllCustomerCountries, ensureCustomerLocationSchema } from './customer-location';

let ready: Promise<void> | null = null;
export function ensureCustomerQualificationSchema() {
  if (!ready) ready = (async () => {
    await ensureCustomerLocationSchema();
    await db().execute(`CREATE TABLE IF NOT EXISTS customer_qualifications (
      customer_id BIGINT UNSIGNED PRIMARY KEY,
      score TINYINT UNSIGNED NOT NULL DEFAULT 0,
      band VARCHAR(24) NOT NULL DEFAULT 'nurture',
      label VARCHAR(80) NOT NULL,
      wants_to_buy TINYINT(1) NOT NULL DEFAULT 0,
      do_not_contact TINYINT(1) NOT NULL DEFAULT 0,
      signals JSON NULL,
      summary VARCHAR(600) NULL,
      next_action VARCHAR(600) NULL,
      history_count INT UNSIGNED NOT NULL DEFAULT 0,
      country VARCHAR(120) NULL,
      last_contact_at DATETIME NULL,
      evaluated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_qualification_priority(score DESC,wants_to_buy),
      INDEX idx_qualification_band(band,score DESC)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e => { ready = null; throw e; });
  return ready;
}

type QualificationRecord = PurchasePriority & {
  customer_id: number;
  history_count: number;
  country: string;
  last_contact_at: string | null;
};

function chunk<T>(list: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function sqlDate(value: unknown) {
  if (!value) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 19).replace('T', ' ') : null;
  const raw = String(value).replace('T', ' ').slice(0, 19);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw;
  const parsed = new Date(String(value));
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 19).replace('T', ' ') : null;
}

async function qualifyCustomer(customer: any, factsBy: Map<number, Record<string, unknown>>, quotesBy: Map<number, any[]>, shipmentsBy: Map<number, any>): Promise<QualificationRecord> {
  const customerId = Number(customer.id);
  const messages = await rows<any>(`SELECT m.id,m.body,m.sender,m.direction,m.created_at
    FROM messages m JOIN conversations c ON c.id=m.conversation_id
    WHERE c.customer_id=? AND m.sender IN ('customer','ai','human')
    ORDER BY m.id DESC LIMIT 200`, [customerId]).catch(() => []);
  messages.reverse();
  const newest = [...messages].reverse();
  const lastInbound = newest.find(m => m.sender === 'customer' && m.direction === 'inbound');
  const lastOutbound = newest.find(m => ['ai', 'human'].includes(String(m.sender)) && m.direction === 'outbound');
  const shipment = shipmentsBy.get(customerId);
  const priority = scorePurchasePotential({
    messages,
    facts: factsBy.get(customerId) || {},
    quotes: quotesBy.get(customerId) || [],
    currentVehicle: !!customer.current_vehicle_id,
    activeShipment: !!shipment?.active,
    hasCompletedShipment: !!shipment?.completed,
    needsReply: Number(lastInbound?.id || 0) > Number(lastOutbound?.id || 0),
    marketingOptOut: !!customer.marketing_opt_out_at,
    staffHold: !!Number(customer.needs_staff),
    lastContact: customer.last_contact,
  });
  const lastContact = sqlDate(customer.last_contact);
  await db().execute(`INSERT INTO customer_qualifications(customer_id,score,band,label,wants_to_buy,do_not_contact,signals,summary,next_action,history_count,country,last_contact_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE score=VALUES(score),band=VALUES(band),label=VALUES(label),wants_to_buy=VALUES(wants_to_buy),
      do_not_contact=VALUES(do_not_contact),signals=VALUES(signals),summary=VALUES(summary),next_action=VALUES(next_action),
      history_count=VALUES(history_count),country=VALUES(country),last_contact_at=VALUES(last_contact_at)`,
    [customerId, priority.score, priority.band, priority.label, priority.wantsToBuy ? 1 : 0, priority.doNotContact ? 1 : 0,
      JSON.stringify(priority.signals), priority.summary, priority.nextAction, messages.length, customer.country || 'Unknown', lastContact]);
  return { ...priority, customer_id: customerId, history_count: messages.length, country: customer.country || 'Unknown', last_contact_at: lastContact };
}

/** Evaluate all or a bounded set of customers using their complete stored conversation history. */
export async function prepareCustomerQualifications(opts: { limit?: number; customerIds?: number[]; actor?: string } = {}) {
  await ensureCustomerQualificationSchema();
  const countries = await refreshAllCustomerCountries(opts.customerIds?.length || 2000, opts.customerIds).catch(() => null);
  const limit = Math.max(1, Math.min(2000, Number(opts.limit) || 1000));
  const idFilter = Array.isArray(opts.customerIds) && opts.customerIds.length
    ? `WHERE cu.id IN (${opts.customerIds.map(() => '?').join(',')})`
    : '';
  const idArgs = idFilter ? opts.customerIds!.map(Number).filter(Number.isSafeInteger) : [];
  const customers = await rows<any>(`SELECT cu.id,cu.country,cu.marketing_opt_out_at,
      COALESCE(s.needs_staff,0) needs_staff,
      (SELECT MAX(m.created_at) FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.customer_id=cu.id) last_contact,
      (SELECT c2.id FROM conversations c2 WHERE c2.customer_id=cu.id ORDER BY COALESCE(c2.last_message_at,c2.created_at) DESC,c2.id DESC LIMIT 1) conversation_id,
      (SELECT cs.current_vehicle_id FROM conversations c3 LEFT JOIN conversation_state cs ON cs.conversation_id=c3.id
        WHERE c3.customer_id=cu.id ORDER BY COALESCE(c3.last_message_at,c3.created_at) DESC,c3.id DESC LIMIT 1) current_vehicle_id
    FROM customers cu
    LEFT JOIN conversations latest_conv ON latest_conv.id=(
      SELECT c4.id FROM conversations c4 WHERE c4.customer_id=cu.id ORDER BY COALESCE(c4.last_message_at,c4.created_at) DESC,c4.id DESC LIMIT 1
    )
    LEFT JOIN conversation_state s ON s.conversation_id=latest_conv.id
    ${idFilter}
    ORDER BY last_contact DESC,cu.id DESC LIMIT ${limit}`, idArgs);

  const ids = customers.map(c => Number(c.id));
  const factsBy = new Map<number, Record<string, unknown>>();
  const quotesBy = new Map<number, any[]>();
  const shipmentsBy = new Map<number, { active?: boolean; completed?: boolean }>();
  for (const idsChunk of chunk(ids, 200)) {
    const marks = idsChunk.map(() => '?').join(',');
    const [facts, quotes, shipments] = await Promise.all([
      rows<any>(`SELECT customer_id,fact_key,fact_value FROM customer_facts WHERE customer_id IN (${marks}) AND active=1`, idsChunk).catch(() => []),
      rows<any>(`SELECT customer_id,status,created_at,quoted_total_usd FROM quote_requests WHERE customer_id IN (${marks}) ORDER BY id DESC`, idsChunk).catch(() => []),
      rows<any>(`SELECT customer_id,SUM(current_status<>'completed') active,SUM(current_status='completed') completed FROM shipments WHERE customer_id IN (${marks}) GROUP BY customer_id`, idsChunk).catch(() => []),
    ]);
    for (const f of facts) {
      const key = Number(f.customer_id), found = factsBy.get(key) || {};
      found[String(f.fact_key)] = f.fact_value;
      factsBy.set(key, found);
    }
    for (const q of quotes) {
      const key = Number(q.customer_id), list = quotesBy.get(key) || [];
      list.push(q); quotesBy.set(key, list);
    }
    for (const sh of shipments) shipmentsBy.set(Number(sh.customer_id), { active: Number(sh.active) > 0, completed: Number(sh.completed) > 0 });
  }

  const results: QualificationRecord[] = [];
  for (const group of chunk(customers, 10)) {
    const scored = await Promise.all(group.map(c => qualifyCustomer(c, factsBy, quotesBy, shipmentsBy).catch(() => null)));
    for (const item of scored) if (item) results.push(item);
  }
  results.sort((a, b) => b.score - a.score);
  const counts = results.reduce((acc: Record<string, number>, item) => {
    acc[item.band] = (acc[item.band] || 0) + 1; return acc;
  }, {});
  await db().execute("INSERT INTO agent_control_audit(actor,action,entity) VALUES(?,?,?)",
    [String(opts.actor || 'work-agent').slice(0, 191), 'prepare_customer_qualifications',
      `scanned=${customers.length};hot=${counts.hot || 0};warm=${counts.warm || 0};countries=${countries?.resolved || 0}`]).catch(() => null);
  return { scanned: customers.length, counts, countries, results };
}

export async function qualifyOneCustomer(customerId: number) {
  const result = await prepareCustomerQualifications({ customerIds: [customerId], limit: 1, actor: 'sales-agent' });
  return result.results[0] || null;
}

export async function qualificationForCustomer(customerId: number) {
  await ensureCustomerQualificationSchema();
  return one<any>('SELECT * FROM customer_qualifications WHERE customer_id=? LIMIT 1', [customerId]);
}
