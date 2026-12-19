/*
  Customer location resolution.
  Priority: an existing saved country, international phone metadata, explicit words in the
  customer's recorded history, then the request's trusted hosting/IP geolocation for website chat.
  Inferred values record their source and confidence so staff can correct them safely.
*/
import { parsePhoneNumberFromString, getCountries, type CountryCode } from 'libphonenumber-js/max';
import { db, one, rows } from './db';

let schemaReady: Promise<void> | null = null;
export function ensureCustomerLocationSchema() {
  if (!schemaReady) schemaReady = (async () => {
    for (const [column, definition] of [
      ['country_source', 'VARCHAR(40) NULL'],
      ['country_confidence', 'DECIMAL(4,2) NULL'],
    ] as Array<[string, string]>) {
      try { await db().execute(`ALTER TABLE customers ADD COLUMN ${column} ${definition}`); }
      catch (e: any) { if (e?.code !== 'ER_DUP_FIELDNAME') throw e; }
    }
  })().catch(e => { schemaReady = null; throw e; });
  return schemaReady;
}

const names = new Map<string, string>();
try {
  const display = new Intl.DisplayNames(['en'], { type: 'region' });
  for (const code of getCountries()) names.set(code, display.of(code) || code);
} catch { /* Intl country names are optional; ISO code remains the fallback */ }

const ALIASES: Record<string, string> = {
  UAE: 'United Arab Emirates', USA: 'United States', 'UNITED STATES OF AMERICA': 'United States',
  UK: 'United Kingdom', 'GREAT BRITAIN': 'United Kingdom', 'DR CONGO': 'Democratic Republic of the Congo',
  'DRC': 'Democratic Republic of the Congo', 'IVORY COAST': "Côte d'Ivoire", 'SOUTH KOREA': 'South Korea',
  'NORTH KOREA': 'North Korea', 'CZECH REPUBLIC': 'Czechia', 'BURMA': 'Myanmar', 'RUSSIA': 'Russia',
};

const nameEntries = (() => {
  const all = new Map<string, string>();
  for (const value of names.values()) all.set(value.toUpperCase(), value);
  for (const [alias, value] of Object.entries(ALIASES)) all.set(alias, value);
  return [...all.entries()].sort((a, b) => b[0].length - a[0].length);
})();

export type CountryDetection = { country: string; code: string | null; source: string; confidence: number };

function clean(value: unknown, max = 1000) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function countryName(code: unknown) {
  const value = String(code || '').toUpperCase() as CountryCode;
  return names.get(value) || (value.length === 2 ? value : '');
}

/** Resolve an international number such as +252907780634 using complete phone metadata. */
export function countryFromPhone(value: unknown): CountryDetection | null {
  const raw = clean(value, 50);
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  try {
    const parsed = parsePhoneNumberFromString('+' + digits);
    const code = parsed?.country || null;
    const country = countryName(code);
    if (!code || !country) return null;
    return { country, code, source: 'phone_prefix', confidence: parsed?.isValid() ? 0.98 : 0.88 };
  } catch { return null; }
}

/** Find a real country name explicitly mentioned in the customer's own recorded words. */
export function countryFromText(value: unknown): CountryDetection | null {
  const text = ` ${clean(value, 8000).toUpperCase()} `;
  if (!text.trim()) return null;
  for (const [needle, country] of nameEntries) {
    if (needle.length < 3) continue;
    if (text.includes(` ${needle} `) || text.includes(`TO ${needle}`) || text.includes(`IN ${needle}`)) {
      const code = [...names.entries()].find(([, name]) => name === country)?.[0] || null;
      return { country, code, source: 'conversation_history', confidence: 0.82 };
    }
  }
  return null;
}

export async function detectCustomerCountry(input: {
  phone?: unknown; whatsapp?: unknown; external_id?: unknown; existing?: unknown;
  existing_source?: unknown; messages?: unknown[];
}): Promise<CountryDetection> {
  const existing = clean(input.existing, 120);
  if (existing && existing.toLowerCase() !== 'unknown' && input.existing_source !== 'phone_prefix' && input.existing_source !== 'conversation_history') {
    return { country: existing, code: null, source: String(input.existing_source || 'existing'), confidence: 1 };
  }
  const phone = countryFromPhone(input.phone) || countryFromPhone(input.whatsapp) || countryFromPhone(input.external_id);
  if (phone) return phone;
  const fromWords = countryFromText((input.messages || []).map(clean).join('\n'));
  if (fromWords) return fromWords;
  const byPhone = countryFromPhone(input.phone) || countryFromPhone(input.whatsapp) || countryFromPhone(input.external_id);
  if (byPhone) return byPhone;
  if (existing) return { country: existing, code: null, source: String(input.existing_source || 'existing'), confidence: 0.7 };
  return { country: 'Unknown', code: null, source: 'unresolved', confidence: 0 };
}

export async function saveCustomerCountry(customerId: number, detected: CountryDetection, force = false) {
  await ensureCustomerLocationSchema();
  const current = await one<any>('SELECT country,country_source FROM customers WHERE id=? LIMIT 1', [customerId]);
  if (!current) return detected;
  const hasValue = !!clean(current.country) && String(current.country).toLowerCase() !== 'unknown';
  if (!force && hasValue && String(current.country_source || '') === 'admin') return {
    country: String(current.country), code: null, source: 'admin', confidence: 1,
  };
  if (!force && hasValue && detected.source === 'unresolved') return {
    country: String(current.country), code: null, source: String(current.country_source || 'existing'), confidence: 1,
  };
  if (!force && hasValue && String(current.country) === detected.country && String(current.country_source || '') === detected.source) {
    return detected;
  }
  await db().execute('UPDATE customers SET country=?,country_source=?,country_confidence=? WHERE id=?',
    [detected.country || 'Unknown', detected.source, detected.confidence, customerId]);
  return detected;
}

export async function resolveCustomerCountry(customerId: number, force = false) {
  await ensureCustomerLocationSchema();
  const c = await one<any>('SELECT id,phone,whatsapp_id,facebook_psid,country,country_source FROM customers WHERE id=? LIMIT 1', [customerId]);
  if (!c) return null;
  let messages: any[] = [];
  if (!countryFromPhone(c.phone) && !countryFromPhone(c.whatsapp_id)) {
    messages = await rows<any>(`SELECT m.body FROM messages m JOIN conversations co ON co.id=m.conversation_id
      WHERE co.customer_id=? AND m.sender='customer' AND m.direction='inbound' ORDER BY m.id DESC LIMIT 200`, [customerId]).catch(() => []);
  }
  const detected = await detectCustomerCountry({
    phone: c.phone, whatsapp: c.whatsapp_id, external_id: c.facebook_psid, existing: c.country,
    existing_source: c.country_source, messages: messages.map(m => m.body),
  });
  return saveCustomerCountry(customerId, detected, force);
}

/** Backfill every customer using phone metadata and recorded history. No paid AI call is made. */
export async function refreshAllCustomerCountries(limit = 2000, customerIds?: number[]) {
  await ensureCustomerLocationSchema();
  const cap = Math.max(1, Math.min(5000, Number(limit) || 2000));
  const ids = (customerIds || []).map(Number).filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 500);
  const list = ids.length
    ? await rows<any>(`SELECT id FROM customers WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY COALESCE(updated_at,created_at) DESC`, ids)
    : await rows<any>(`SELECT id FROM customers ORDER BY COALESCE(updated_at,created_at) DESC LIMIT ${cap}`);
  let updated = 0, resolved = 0;
  for (let i = 0; i < list.length; i += 20) {
    const results = await Promise.all(list.slice(i, i + 20).map((row: any) => resolveCustomerCountry(Number(row.id)).catch(() => null)));
    for (const result of results) {
      if (result) {
        updated++;
        if (result.country && result.country !== 'Unknown') resolved++;
      }
    }
  }
  return { scanned: list.length, updated, resolved };
}

let warmPromise: Promise<any> | null = null;
/** One deterministic country backfill per server process; no external AI call or customer contact. */
export function warmCustomerCountries() {
  if (!warmPromise) warmPromise = refreshAllCustomerCountries(3000).catch(e => { warmPromise = null; throw e; });
  return warmPromise;
}
