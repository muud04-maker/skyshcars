/*
  Privacy-conscious first-party visitor analytics.

  - The browser creates a random visitor id and a short-lived session id.
  - Only a salted SHA-256 digest of those ids is stored. Raw IPs are never persisted.
  - Country comes from trusted hosting/CDN headers first, then a one-time IP lookup.
  - Page context is limited to a known path and safe intent fields; messages, phone numbers,
    email addresses and credentials are never sent to this module.
*/
import { createHash } from 'crypto';
import { db, one, rows } from './db';

export type VisitorIntent =
  | 'vehicle_details'
  | 'vehicle_search'
  | 'browse_cars'
  | 'browse_motorcycles'
  | 'shipping_quote'
  | 'shipping_information'
  | 'contact_sales'
  | 'saved_vehicles'
  | 'account'
  | 'browsing';

export type CountryGeo = { code: string | null; name: string | null; source: string };

let ready: Promise<void> | null = null;
const geoCache = new Map<string, { value: CountryGeo; expires: number }>();
let lastRetentionRun = 0;

export function ensureVisitorAnalyticsSchema() {
  if (!ready) {
    ready = (async () => {
      await db().execute(`CREATE TABLE IF NOT EXISTS website_visitor_sessions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        visitor_hash CHAR(64) NOT NULL,
        session_hash CHAR(64) NOT NULL,
        country_code CHAR(2) NULL,
        country_name VARCHAR(120) NULL,
        country_source VARCHAR(30) NULL,
        region VARCHAR(120) NULL,
        city VARCHAR(120) NULL,
        browser VARCHAR(60) NULL,
        device_type VARCHAR(30) NULL,
        operating_system VARCHAR(60) NULL,
        browser_locale VARCHAR(40) NULL,
        timezone VARCHAR(80) NULL,
        referrer_host VARCHAR(191) NULL,
        landing_path VARCHAR(512) NOT NULL,
        last_path VARCHAR(512) NOT NULL,
        intent VARCHAR(40) NOT NULL DEFAULT 'browsing',
        intent_detail VARCHAR(500) NULL,
        page_views INT UNSIGNED NOT NULL DEFAULT 1,
        first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_visitor_session(session_hash),
        INDEX idx_visitor_hash(visitor_hash),
        INDEX idx_visitor_last_seen(last_seen),
        INDEX idx_visitor_country(country_code,last_seen),
        INDEX idx_visitor_intent(intent,last_seen)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      await db().execute(`CREATE TABLE IF NOT EXISTS website_visitor_events (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        visitor_session_id BIGINT UNSIGNED NOT NULL,
        path VARCHAR(512) NOT NULL,
        intent VARCHAR(40) NOT NULL,
        event_type VARCHAR(40) NOT NULL DEFAULT 'page_view',
        intent_detail VARCHAR(500) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_visitor_event_session(visitor_session_id,created_at),
        INDEX idx_visitor_event_time(created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      try { await db().execute(`ALTER TABLE website_visitor_events ADD COLUMN event_type VARCHAR(40) NOT NULL DEFAULT 'page_view' AFTER intent`); }
      catch (error: any) { if (error?.code !== 'ER_DUP_FIELDNAME') throw error; }
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

const clean = (value: unknown, max = 500) =>
  String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const digest = (value: string) => {
  const salt = String(
    process.env.VISITOR_HASH_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.ADMIN_PASSWORD ||
    'skycars-visitor-analytics-v1',
  );
  return createHash('sha256').update(`${salt}:${value}`).digest('hex');
};

function validAnonymousId(value: unknown) {
  return /^[A-Za-z0-9_-]{16,100}$/.test(String(value || ''));
}

function countryName(code: string) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

function countryFromCode(raw: unknown, source: string): CountryGeo | null {
  const code = String(raw || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || ['XX', 'ZZ', 'T1'].includes(code)) return null;
  return { code, name: countryName(code), source };
}

/** Country supplied by the hosting provider or CDN. No external call is needed in this case. */
export function countryFromHeaders(headers: Headers): CountryGeo {
  const candidates: Array<[string, string]> = [
    ['cf-ipcountry', 'cloudflare'],
    ['x-vercel-ip-country', 'vercel'],
    ['cloudfront-viewer-country', 'cloudfront'],
    ['x-country-code', 'hosting'],
    ['x-geo-country', 'hosting'],
    ['x-hostinger-country', 'hostinger'],
  ];
  for (const [header, source] of candidates) {
    const found = countryFromCode(headers.get(header), source);
    if (found) return found;
  }
  return { code: null, name: null, source: 'unknown' };
}

/** Trusted hosting/CDN country first; otherwise one cached IP lookup. No raw IP is persisted. */
export async function countryForRequest(req: Request): Promise<CountryGeo> {
  const fromHeaders = countryFromHeaders(req.headers);
  if (fromHeaders.code || fromHeaders.name) return fromHeaders;
  return lookupCountry(requestIp(req.headers));
}

function requestIp(headers: Headers) {
  const forwarded = headers.get('x-forwarded-for');
  return clean(
    forwarded ? forwarded.split(',')[0].trim() : headers.get('x-real-ip') || headers.get('cf-connecting-ip') || '',
    64,
  );
}

function isPublicIp(ip: string) {
  if (!ip || ip === 'unknown' || ip === '::1') return false;
  if (/^10\./.test(ip) || /^127\./.test(ip) || /^169\.254\./.test(ip) || /^192\.168\./.test(ip)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return false;
  return /^[0-9a-f:.]+$/i.test(ip);
}

async function lookupCountry(ip: string): Promise<CountryGeo> {
  if (!isPublicIp(ip)) return { code: null, name: null, source: 'unknown' };
  const cached = geoCache.get(ip);
  if (cached && cached.expires > Date.now()) return cached.value;
  try {
    const response = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country_code,country`, {
      signal: AbortSignal.timeout(2500),
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json: any = await response.json();
    if (!json?.success) throw new Error('lookup unavailable');
    const value = (
      countryFromCode(json.country_code, 'ip_lookup') || {
        code: null,
        name: clean(json.country, 120) || null,
        source: 'ip_lookup',
      }
    );
    geoCache.set(ip, { value, expires: Date.now() + 24 * 60 * 60 * 1000 });
    if (geoCache.size > 5000) {
      for (const [key, entry] of geoCache) if (entry.expires <= Date.now()) geoCache.delete(key);
    }
    return value;
  } catch {
    const value: CountryGeo = { code: null, name: null, source: 'unknown' };
    geoCache.set(ip, { value, expires: Date.now() + 60 * 60 * 1000 });
    return value;
  }
}

function deviceFromUserAgent(userAgent: string) {
  const ua = userAgent.toLowerCase();
  const device_type = /ipad|tablet|playbook/.test(ua)
    ? 'tablet'
    : /mobile|iphone|ipod|android/.test(ua)
      ? 'mobile'
      : 'desktop';
  const browser = /edg\//.test(ua)
    ? 'Edge'
    : /opr\//.test(ua)
      ? 'Opera'
      : /chrome\//.test(ua)
        ? 'Chrome'
        : /safari\//.test(ua)
          ? 'Safari'
          : /firefox\//.test(ua)
            ? 'Firefox'
            : 'Other';
  const operating_system = /windows/.test(ua)
    ? 'Windows'
    : /android/.test(ua)
      ? 'Android'
      : /iphone|ipad|ios/.test(ua)
        ? 'iOS'
        : /mac os/.test(ua)
          ? 'macOS'
          : /linux/.test(ua)
            ? 'Linux'
            : 'Other';
  return { device_type, browser, operating_system };
}

function safePath(value: unknown) {
  const path = clean(value, 512).split('?')[0].split('#')[0];
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/admin') || path.startsWith('/api') || path.startsWith('/lab')) {
    return '/';
  }
  return path || '/';
}

export function visitorIntent(path: string, detail = ''): { intent: VisitorIntent; intent_detail: string | null } {
  const p = safePath(path);
  const safeDetail = clean(detail, 500);
  if (/^\/vehicles\/\d+\/?$/.test(p)) return { intent: 'vehicle_details', intent_detail: safeDetail || p };
  if (p === '/vehicles') return { intent: 'vehicle_search', intent_detail: safeDetail || null };
  if (p === '/cars') return { intent: 'browse_cars', intent_detail: safeDetail || null };
  if (p === '/motorcycles') return { intent: 'browse_motorcycles', intent_detail: safeDetail || null };
  if (p === '/quote') return { intent: 'shipping_quote', intent_detail: safeDetail || null };
  if (p === '/shipping' || p === '/destinations') return { intent: 'shipping_information', intent_detail: safeDetail || null };
  if (p === '/contact') return { intent: 'contact_sales', intent_detail: safeDetail || null };
  if (p === '/account') return { intent: 'account', intent_detail: safeDetail || null };
  if (/^\/vehicles\//.test(p)) return { intent: 'vehicle_search', intent_detail: safeDetail || null };
  return { intent: 'browsing', intent_detail: safeDetail || null };
}

function safeIntentDetail(input: any) {
  const source = input && typeof input === 'object' ? input : {};
  const parts: string[] = [];
  for (const key of ['q', 'brand', 'model', 'category', 'stock', 'vehicle', 'body', 'fuel', 'destination']) {
    const value = clean(source[key], 100);
    if (!value || /\S+@\S+\.\S+/.test(value) || /\+?\d[\d\s()-]{6,}/.test(value)) continue;
    parts.push(`${key}: ${value}`);
  }
  return parts.join(' | ').slice(0, 500) || null;
}

function referrerHost(value: unknown) {
  try {
    const url = new URL(String(value || ''));
    return /^https?:$/.test(url.protocol) ? clean(url.hostname, 191) || null : null;
  } catch {
    return null;
  }
}

export async function trackVisitor(req: Request, input: any) {
  await ensureVisitorAnalyticsSchema();
  const visitorId = String(input?.visitor_id || '');
  const sessionId = String(input?.session_id || '');
  if (!validAnonymousId(visitorId) || !validAnonymousId(sessionId)) throw new Error('Invalid visitor identifier');

  const visitorHash = digest(visitorId);
  const sessionHash = digest(`session:${sessionId}`);
  const path = safePath(input?.path);
  const eventType = ['page_view', 'whatsapp_click', 'quote_submit'].includes(String(input?.event_type || ''))
    ? String(input.event_type)
    : 'page_view';
  const intent = eventType === 'quote_submit'
    ? { intent: 'shipping_quote' as VisitorIntent, intent_detail: safeIntentDetail(input?.intent) }
    : eventType === 'whatsapp_click'
      ? { intent: 'contact_sales' as VisitorIntent, intent_detail: safeIntentDetail(input?.intent) || 'WhatsApp contact click' }
      : visitorIntent(path, safeIntentDetail(input?.intent));
  const existing = await one<any>(
    `SELECT country_code,country_name,country_source FROM website_visitor_sessions WHERE session_hash=? LIMIT 1`,
    [sessionHash],
  ).catch(() => null);
  let country = countryFromHeaders(req.headers);
  if (!country.code && existing?.country_code) {
    country = {
      code: String(existing.country_code),
      name: existing.country_name ? String(existing.country_name) : countryName(String(existing.country_code)),
      source: String(existing.country_source || 'cached'),
    };
  }
  if (!country.code) country = await lookupCountry(requestIp(req.headers));

  const ua = deviceFromUserAgent(String(req.headers.get('user-agent') || ''));
  const referrer = referrerHost(input?.referrer);
  const browserLocale = clean(input?.locale, 40) || null;
  const timezone = clean(input?.timezone, 80) || null;

  const [result]: any = await db().execute(
    `INSERT INTO website_visitor_sessions(
      visitor_hash,session_hash,country_code,country_name,country_source,browser,device_type,
      operating_system,browser_locale,timezone,referrer_host,landing_path,last_path,intent,intent_detail,page_views
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
    ON DUPLICATE KEY UPDATE
      country_code=COALESCE(VALUES(country_code),country_code),
      country_name=COALESCE(VALUES(country_name),country_name),
      country_source=IF(VALUES(country_code) IS NULL,country_source,VALUES(country_source)),
      browser=COALESCE(VALUES(browser),browser),
      device_type=COALESCE(VALUES(device_type),device_type),
      operating_system=COALESCE(VALUES(operating_system),operating_system),
      browser_locale=COALESCE(VALUES(browser_locale),browser_locale),
      timezone=COALESCE(VALUES(timezone),timezone),
      referrer_host=COALESCE(VALUES(referrer_host),referrer_host),
      last_path=VALUES(last_path),intent=VALUES(intent),intent_detail=VALUES(intent_detail),
      page_views=page_views+${eventType === 'page_view' ? 1 : 0},last_seen=NOW()`,
    [
      visitorHash, sessionHash, country.code, country.name, country.source,
      ua.browser, ua.device_type, ua.operating_system, browserLocale, timezone, referrer,
      path, path, intent.intent, intent.intent_detail,
    ],
  );
  const sessionRow = existing
    ? await one<any>('SELECT id FROM website_visitor_sessions WHERE session_hash=? LIMIT 1', [sessionHash])
    : { id: Number(result?.insertId || 0) };
  if (sessionRow?.id) {
    await db().execute(
      'INSERT INTO website_visitor_events(visitor_session_id,path,intent,event_type,intent_detail) VALUES(?,?,?,?,?)',
      [Number(sessionRow.id), path, intent.intent, eventType, intent.intent_detail],
    );
  }
  if (Date.now() - lastRetentionRun > 24 * 60 * 60 * 1000) {
    lastRetentionRun = Date.now();
    await Promise.all([
      db().execute('DELETE FROM website_visitor_events WHERE created_at < NOW() - INTERVAL 180 DAY').catch(() => {}),
      db().execute('DELETE FROM website_visitor_sessions WHERE last_seen < NOW() - INTERVAL 180 DAY').catch(() => {}),
    ]);
  }
  return { ok: true, country: country.code, intent: intent.intent };
}

export type VisitorFilters = {
  days?: number;
  country?: string;
  intent?: string;
  q?: string;
  page?: number;
  limit?: number;
};

export async function visitorOverview(filters: VisitorFilters = {}) {
  await ensureVisitorAnalyticsSchema();
  const days = [1, 7, 30, 90].includes(Number(filters.days)) ? Number(filters.days) : 30;
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.max(10, Math.min(100, Number(filters.limit) || 50));
  const since = `NOW() - INTERVAL ${days} DAY`;
  const where: string[] = [`last_seen >= ${since}`];
  const args: any[] = [];
  const countryRaw = clean(filters.country, 12).toUpperCase();
  if (countryRaw === '--' || countryRaw === 'UNKNOWN') {
    where.push('(country_code IS NULL OR country_code=?)');
    args.push('');
  } else if (/^[A-Z]{2}$/.test(countryRaw)) {
    where.push('country_code=?');
    args.push(countryRaw);
  }
  const intent = clean(filters.intent, 40);
  if (intent) {
    where.push('intent=?');
    args.push(intent);
  }
  const q = clean(filters.q, 120);
  if (q) {
    const like = `%${q}%`;
    where.push('(country_name LIKE ? OR last_path LIKE ? OR intent_detail LIKE ? OR referrer_host LIKE ? OR browser LIKE ? OR device_type LIKE ?)');
    args.push(like, like, like, like, like, like);
  }
  const filterSql = where.join(' AND ');

  const [totals, today, week, month, returning, countries, intents, devices, sources, popularRaw, eventCounts, identified, visitors, total] = await Promise.all([
    one<any>(`SELECT COUNT(DISTINCT visitor_hash) visitors,COUNT(*) sessions,COALESCE(SUM(page_views),0) page_views,
        COUNT(DISTINCT CASE WHEN last_seen>=NOW()-INTERVAL 5 MINUTE THEN visitor_hash END) live_now
      FROM website_visitor_sessions WHERE ${filterSql}`, args),
    one<any>(`SELECT COUNT(DISTINCT visitor_hash) visitors,COUNT(*) sessions,COALESCE(SUM(page_views),0) page_views
      FROM website_visitor_sessions WHERE last_seen>=CURDATE()`),
    one<any>(`SELECT COUNT(DISTINCT visitor_hash) visitors FROM website_visitor_sessions WHERE last_seen>=NOW()-INTERVAL 7 DAY`).catch(() => null),
    one<any>(`SELECT COUNT(DISTINCT visitor_hash) visitors FROM website_visitor_sessions WHERE last_seen>=NOW()-INTERVAL 30 DAY`).catch(() => null),
    one<any>(`SELECT COUNT(*) n FROM (SELECT visitor_hash FROM website_visitor_sessions
      WHERE last_seen>=${since} GROUP BY visitor_hash HAVING COUNT(DISTINCT session_hash)>1) returning`).catch(() => null),
    rows<any>(`SELECT COALESCE(country_code,'--') code,COALESCE(country_name,'Unknown') name,
        COUNT(DISTINCT visitor_hash) visitors,COUNT(*) sessions,COALESCE(SUM(page_views),0) page_views
      FROM website_visitor_sessions WHERE ${filterSql}
      GROUP BY country_code,country_name ORDER BY visitors DESC,sessions DESC LIMIT 30`, args),
    rows<any>(`SELECT intent,COUNT(DISTINCT visitor_hash) visitors,COUNT(*) sessions
      FROM website_visitor_sessions WHERE ${filterSql}
      GROUP BY intent ORDER BY visitors DESC LIMIT 20`, args),
    rows<any>(`SELECT COALESCE(device_type,'unknown') label,COUNT(DISTINCT visitor_hash) visitors
      FROM website_visitor_sessions WHERE ${filterSql} GROUP BY device_type ORDER BY visitors DESC`, args).catch(() => []),
    rows<any>(`SELECT COALESCE(referrer_host,'Direct / app') label,COUNT(DISTINCT visitor_hash) visitors
      FROM website_visitor_sessions WHERE ${filterSql} GROUP BY referrer_host ORDER BY visitors DESC LIMIT 15`, args).catch(() => []),
    rows<any>(`SELECT CAST(SUBSTRING_INDEX(SUBSTRING_INDEX(e.path,'?',1),'/',-1) AS UNSIGNED) vehicle_id,
        COUNT(*) page_views,COUNT(DISTINCT s.visitor_hash) visitors
      FROM website_visitor_events e JOIN website_visitor_sessions s ON s.id=e.visitor_session_id
      WHERE e.event_type='page_view' AND e.path REGEXP '^/vehicles/[0-9]+/?$' AND s.last_seen>=${since}
      GROUP BY vehicle_id ORDER BY page_views DESC LIMIT 12`).catch(() => []),
    one<any>(`SELECT
        SUM(e.event_type='whatsapp_click') whatsapp_clicks,
        SUM(e.event_type='quote_submit') quote_submits,
        COUNT(DISTINCT CASE WHEN e.event_type IN ('whatsapp_click','quote_submit') THEN e.visitor_session_id END) converting_sessions
      FROM website_visitor_events e JOIN website_visitor_sessions s ON s.id=e.visitor_session_id
      WHERE s.last_seen>=${since}`).catch(() => null),
    one<any>(`SELECT COUNT(DISTINCT cu.id) n FROM customers cu
      JOIN conversations c ON c.customer_id=cu.id
      WHERE c.last_message_at>=${since}`).catch(() => null),
    rows<any>(`SELECT id,visitor_hash,session_hash,country_code,country_name,country_source,city,region,
        browser,device_type,operating_system,browser_locale,timezone,referrer_host,landing_path,last_path,
        intent,intent_detail,page_views,first_seen,last_seen,
        SUBSTRING_INDEX((SELECT GROUP_CONCAT(e.path ORDER BY e.created_at DESC SEPARATOR ' | ')
          FROM website_visitor_events e WHERE e.visitor_session_id=website_visitor_sessions.id),' | ',5) recent_paths
      FROM website_visitor_sessions WHERE ${filterSql}
      ORDER BY last_seen DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, args),
    one<any>(`SELECT COUNT(*) n FROM website_visitor_sessions WHERE ${filterSql}`, args),
  ]);

  const vehicleIds = popularRaw.map((row: any) => Number(row.vehicle_id)).filter(Boolean);
  const vehicleRows = vehicleIds.length ? await rows<any>(
    `SELECT id,stock_no,brand,model,model_year FROM vehicles WHERE id IN (${vehicleIds.map(() => '?').join(',')})`,
    vehicleIds,
  ).catch(() => []) : [];
  const vehicleById = new Map(vehicleRows.map((row: any) => [Number(row.id), row]));
  const popularVehicles = popularRaw.map((row: any) => {
    const vehicle: any = vehicleById.get(Number(row.vehicle_id));
    return {
      ...row,
      title: vehicle ? [vehicle.model_year, vehicle.brand, vehicle.model].filter(Boolean).join(' ') : `Vehicle #${row.vehicle_id}`,
      stock_no: vehicle?.stock_no || null,
      href: `/vehicles/${row.vehicle_id}`,
    };
  });

  return {
    days,
    stats: {
      visitors: Number(totals?.visitors || 0),
      sessions: Number(totals?.sessions || 0),
      page_views: Number(totals?.page_views || 0),
      live_now: Number(totals?.live_now || 0),
      today_visitors: Number(today?.visitors || 0),
      today_page_views: Number(today?.page_views || 0),
      week_visitors: Number(week?.visitors || 0),
      month_visitors: Number(month?.visitors || 0),
      returning_visitors: Number(returning?.n || 0),
      identified_customers: Number(identified?.n || 0),
      whatsapp_clicks: Number(eventCounts?.whatsapp_clicks || 0),
      quote_submits: Number(eventCounts?.quote_submits || 0),
      conversion_rate: Number(totals?.sessions || 0)
        ? Math.round((Number(eventCounts?.converting_sessions || 0) / Number(totals.sessions)) * 100)
        : 0,
      countries: countries.length,
    },
    countries,
    intents,
    devices,
    sources,
    popularVehicles,
    visitors: visitors.map((row: any) => ({
      ...row,
      id: Number(row.id),
      page_views: Number(row.page_views || 0),
      visitor_label: `Visitor ${String(row.visitor_hash || '').slice(0, 8)}`,
      recent_paths: String(row.recent_paths || '').split(' | ').filter(Boolean),
    })),
    total: Number(total?.n || 0),
    page,
    limit,
  };
}
