import { db, one } from './db';

export type FxCurrency = { code: string; name: string; region: 'Base' | 'Africa' | 'Middle East' };
export const FX_CURRENCIES: FxCurrency[] = [
  { code: 'USD', name: 'US Dollar', region: 'Base' },
  { code: 'NGN', name: 'Nigerian Naira', region: 'Africa' },
  { code: 'GHS', name: 'Ghanaian Cedi', region: 'Africa' },
  { code: 'KES', name: 'Kenyan Shilling', region: 'Africa' },
  { code: 'TZS', name: 'Tanzanian Shilling', region: 'Africa' },
  { code: 'UGX', name: 'Ugandan Shilling', region: 'Africa' },
  { code: 'ZAR', name: 'South African Rand', region: 'Africa' },
  { code: 'ZMW', name: 'Zambian Kwacha', region: 'Africa' },
  { code: 'RWF', name: 'Rwandan Franc', region: 'Africa' },
  { code: 'ETB', name: 'Ethiopian Birr', region: 'Africa' },
  { code: 'DZD', name: 'Algerian Dinar', region: 'Africa' },
  { code: 'MAD', name: 'Moroccan Dirham', region: 'Africa' },
  { code: 'EGP', name: 'Egyptian Pound', region: 'Africa' },
  { code: 'TND', name: 'Tunisian Dinar', region: 'Africa' },
  { code: 'XOF', name: 'West African CFA Franc', region: 'Africa' },
  { code: 'XAF', name: 'Central African CFA Franc', region: 'Africa' },
  { code: 'MZN', name: 'Mozambican Metical', region: 'Africa' },
  { code: 'AOA', name: 'Angolan Kwanza', region: 'Africa' },
  { code: 'BWP', name: 'Botswana Pula', region: 'Africa' },
  { code: 'MUR', name: 'Mauritian Rupee', region: 'Africa' },
  { code: 'SZL', name: 'Eswatini Lilangeni', region: 'Africa' },
  { code: 'NAD', name: 'Namibian Dollar', region: 'Africa' },
  { code: 'MGA', name: 'Malagasy Ariary', region: 'Africa' },
  { code: 'GMD', name: 'Gambian Dalasi', region: 'Africa' },
  { code: 'SLL', name: 'Sierra Leone Leone', region: 'Africa' },
  { code: 'LRD', name: 'Liberian Dollar', region: 'Africa' },
  { code: 'SDG', name: 'Sudanese Pound', region: 'Africa' },
  { code: 'SSP', name: 'South Sudanese Pound', region: 'Africa' },
  { code: 'DJF', name: 'Djiboutian Franc', region: 'Africa' },
  { code: 'ERN', name: 'Eritrean Nakfa', region: 'Africa' },
  { code: 'SOS', name: 'Somali Shilling', region: 'Africa' },
  { code: 'LYD', name: 'Libyan Dinar', region: 'Africa' },
  { code: 'MRU', name: 'Mauritanian Ouguiya', region: 'Africa' },
  { code: 'CVE', name: 'Cape Verdean Escudo', region: 'Africa' },
  { code: 'STN', name: 'Sao Tome Dobra', region: 'Africa' },
  { code: 'KMF', name: 'Comorian Franc', region: 'Africa' },
  { code: 'SCR', name: 'Seychellois Rupee', region: 'Africa' },
  { code: 'AED', name: 'UAE Dirham', region: 'Middle East' },
  { code: 'SAR', name: 'Saudi Riyal', region: 'Middle East' },
  { code: 'QAR', name: 'Qatari Riyal', region: 'Middle East' },
  { code: 'KWD', name: 'Kuwaiti Dinar', region: 'Middle East' },
  { code: 'BHD', name: 'Bahraini Dinar', region: 'Middle East' },
  { code: 'OMR', name: 'Omani Rial', region: 'Middle East' },
  { code: 'JOD', name: 'Jordanian Dinar', region: 'Middle East' },
  { code: 'LBP', name: 'Lebanese Pound', region: 'Middle East' },
  { code: 'IQD', name: 'Iraqi Dinar', region: 'Middle East' },
  { code: 'ILS', name: 'Israeli New Shekel', region: 'Middle East' },
  { code: 'TRY', name: 'Turkish Lira', region: 'Middle East' },
  { code: 'YER', name: 'Yemeni Rial', region: 'Middle East' },
  { code: 'SYP', name: 'Syrian Pound', region: 'Middle East' },
  { code: 'IRR', name: 'Iranian Rial', region: 'Middle East' },
];

export type FxSnapshot = { base: 'USD'; rates: Record<string, number>; source: string; as_of: string | null; fetched_at: string; stale: boolean };
const CACHE_MS = 6 * 60 * 60 * 1000;
const FEED = 'https://open.er-api.com/v6/latest/USD';
let ready: Promise<void> | null = null;
let inflight: Promise<FxSnapshot> | null = null;

export function ensureFxSchema() {
  if (!ready) ready = (async () => {
    await db().execute(`CREATE TABLE IF NOT EXISTS fx_rates(
      base CHAR(3) PRIMARY KEY, rates JSON NOT NULL, source VARCHAR(120) NOT NULL,
      as_of VARCHAR(80) NULL, fetched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  })().catch(e => { ready = null; throw e; });
  return ready;
}

function rowToSnapshot(row: any, stale: boolean): FxSnapshot {
  let rates: Record<string, number> = {};
  try { rates = typeof row.rates === 'string' ? JSON.parse(row.rates) : (row.rates || {}); } catch {}
  const ft = row.fetched_at ? new Date(row.fetched_at) : new Date();
  return { base: 'USD', rates, source: row.source || 'open.er-api.com', as_of: row.as_of || null, fetched_at: Number.isNaN(ft.getTime()) ? new Date().toISOString() : ft.toISOString(), stale };
}

/**
 * Daily-updated USD reference rates. Cached in MySQL for 6 hours; if the external feed is down,
 * the last stored snapshot is returned and flagged stale. Sky Cars prices remain USD-authoritative.
 */
export async function getFxSnapshot(): Promise<FxSnapshot> {
  await ensureFxSchema();
  const cache: any = await one(`SELECT base,rates,source,as_of,fetched_at,TIMESTAMPDIFF(SECOND,fetched_at,NOW()) age_seconds FROM fx_rates WHERE base='USD' LIMIT 1`);
  if (cache && Number(cache.age_seconds) >= 0 && Number(cache.age_seconds) < CACHE_MS / 1000) return rowToSnapshot(cache, false);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const r = await fetch(FEED, { cache: 'no-store', signal: AbortSignal.timeout(9000), headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('FX feed HTTP ' + r.status);
      const j: any = await r.json();
      if (j?.result !== 'success' || !j?.rates || typeof j.rates !== 'object') throw new Error('FX feed returned no rates');
      const wanted = new Set(FX_CURRENCIES.map(c => c.code));
      const rates: Record<string, number> = {};
      for (const c of FX_CURRENCIES) { const v = Number(j.rates[c.code]); if (Number.isFinite(v) && v > 0) rates[c.code] = v; }
      rates.USD = 1;
      if (Object.keys(rates).length < 20) throw new Error('FX feed missing required currencies');
      const asOf = String(j.time_last_update_utc || j.time_last_update || '').slice(0, 80) || null;
      const source = 'open.er-api.com (ExchangeRate-API open access)';
      await db().execute(`INSERT INTO fx_rates(base,rates,source,as_of,fetched_at) VALUES('USD',?,?,?,NOW()) ON DUPLICATE KEY UPDATE rates=VALUES(rates),source=VALUES(source),as_of=VALUES(as_of),fetched_at=NOW()`,
        [JSON.stringify(rates), source, asOf]);
      const fresh: any = await one(`SELECT base,rates,source,as_of,fetched_at,TIMESTAMPDIFF(SECOND,fetched_at,NOW()) age_seconds FROM fx_rates WHERE base='USD' LIMIT 1`);
      return rowToSnapshot(fresh, false);
    } catch (e) {
      if (cache) return rowToSnapshot(cache, true);
      throw e;
    } finally { inflight = null; }
  })();
  return inflight;
}

/** Compact block appended to Sales AI context so it can answer currency questions and quote converted values. */
export async function fxContextForSales(): Promise<string> {
  const s = await getFxSnapshot();
  const compact = ['NGN','GHS','KES','TZS','UGX','ZAR','ZMW','RWF','ETB','DZD','MAD','EGP','TND','XOF','XAF','AED','SAR','QAR','KWD','BHD','OMR','JOD','LBP','IQD','ILS','TRY'];
  const pairs = compact.filter(c => Number(s.rates[c]) > 0).map(c => `${c} ${Number(s.rates[c]).toLocaleString('en-US', { maximumFractionDigits: 2 })}`).join('; ');
  return `LIVE USD REFERENCE EXCHANGE RATES (source ${s.source}; provider last updated ${s.as_of || 'unknown'}; fetched ${s.fetched_at}${s.stale ? '; STALE CACHE - tell the customer rates may be outdated' : ''}). 1 USD = ${pairs}. Use only for indicative conversions; quote the confirmed Sky Cars price in USD as the authoritative amount. When the customer asks any exchange-rate or currency-conversion question, answer the conversion directly and approximately from these rates before asking about a specific vehicle. If they mention a USD vehicle budget, give its local-currency equivalent too. Say 'approximately' and note that daily reference rates are not a payment guarantee.`;
}

export function isFxQuestion(text: string): boolean {
  const t = String(text || ''); if (!t.trim()) return false;
  if (/\b(exchange\s*rates?|forex|currency\s*(?:rate|conversion)|convert(?:ing)?\s+(?:\$|usd|\d)|how much is\s+\$?\d[\d,.]*\s*(?:usd|dollars?)?\s*(?:in|to)\b)/i.test(t)) return true;
  const hasCode = /\b(?:USD|NGN|GHS|KES|TZS|UGX|ZAR|ZMW|RWF|ETB|DZD|MAD|EGP|TND|XOF|XAF|AED|SAR|QAR|KWD|BHD|OMR|JOD|LBP|IQD|ILS|TRY)\b/i.test(t);
  const hasName = /\b(?:naira|cedi|shilling|rand|kwacha|franc|birr|dinar|dirham|riyal|lira|shekel|metical|kwanza|pula|rupee|ariary|dalasi|leone|escudo|dobra|nakfa|ouguiya)\b/i.test(t);
  return (hasCode || hasName) && /\b(?:convert|worth|how much|rate|in|to|from)\b/i.test(t);
}
