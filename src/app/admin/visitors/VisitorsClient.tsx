'use client';

import { useCallback, useEffect, useState } from 'react';

const INTENTS: Record<string, string> = {
  vehicle_details: 'Vehicle details',
  vehicle_search: 'Vehicle search',
  browse_cars: 'Browsing cars',
  browse_motorcycles: 'Browsing motorcycles',
  shipping_quote: 'Shipping quote',
  shipping_information: 'Shipping information',
  contact_sales: 'Contacting sales',
  account: 'Website account',
  browsing: 'General browsing',
};

const when = (value: any) => value ? new Date(String(value).replace(' ', 'T')).toLocaleString() : '-';
const flag = (code: string) => /^[A-Z]{2}$/.test(String(code || ''))
  ? String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0)))
  : '🌐';

function fullPath(row: any) {
  const details = String(row?.intent_detail || '');
  return details && !details.startsWith('/') ? details : row?.last_path || '/';
}

export default function VisitorsClient() {
  const [days, setDays] = useState(30);
  const [filters, setFilters] = useState({ q: '', country: '', intent: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setMessage('');
    const params = new URLSearchParams({ days: String(days), page: String(page), limit: '50' });
    if (filters.q) params.set('q', filters.q);
    if (filters.country) params.set('country', filters.country);
    if (filters.intent) params.set('intent', filters.intent);
    try {
      const response = await fetch('/api/admin/visitors?' + params, { cache: 'no-store' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Could not load visitors');
      setData(json);
    } catch (error: any) {
      setMessage(error?.message || 'Could not load visitors');
    } finally {
      setBusy(false);
    }
  }, [days, filters, page]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const stats = data?.stats || {};
  const countryOptions = data?.countries || [];

  function chooseCountry(code: string) {
    setFilters((current) => ({ ...current, country: current.country === code ? '' : code }));
    setPage(1);
  }

  return <>
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="sectionHead">
        <div>
          <h2>Visitor overview</h2>
          <p className="muted">Anonymous first-party tracking. No names, phone numbers, messages or raw IP addresses are stored.</p>
        </div>
        <span className="badge">{busy ? 'Refreshing...' : 'Updates every minute'}</span>
      </div>
      <div className="stats" style={{ marginTop: 12 }}>
        <div className="stat"><b>{Number(stats.visitors || 0).toLocaleString()}</b><span>Visitors</span></div>
        <div className="stat"><b>{Number(stats.live_now || 0).toLocaleString()}</b><span>Active now</span></div>
        <div className="stat"><b>{Number(stats.today_visitors || 0).toLocaleString()}</b><span>Today</span></div>
        <div className="stat"><b>{Number(stats.week_visitors || 0).toLocaleString()}</b><span>Last 7 days</span></div>
        <div className="stat"><b>{Number(stats.month_visitors || 0).toLocaleString()}</b><span>Last 30 days</span></div>
        <div className="stat"><b>{Number(stats.returning_visitors || 0).toLocaleString()}</b><span>Returning</span></div>
        <div className="stat"><b>{Number(stats.page_views || 0).toLocaleString()}</b><span>Page views</span></div>
        <div className="stat"><b>{Number(stats.countries || 0).toLocaleString()}</b><span>Countries</span></div>
        <div className="stat"><b>{Number(stats.whatsapp_clicks || 0).toLocaleString()}</b><span>WhatsApp clicks</span></div>
        <div className="stat"><b>{Number(stats.conversion_rate || 0)}%</b><span>Visitor-to-inquiry</span></div>
        <div className="stat"><b>{Number(stats.identified_customers || 0).toLocaleString()}</b><span>Identified customers</span></div>
      </div>
    </div>

    <div className="card" style={{ marginBottom: 16 }}>
      <div className="sectionHead">
        <div><h2>Where visitors come from</h2><p className="muted">Select a country to filter the visitor list. Country may show “Unknown” when the network cannot be geolocated.</p></div>
        <select value={days} onChange={(event) => { setDays(Number(event.target.value)); setPage(1); }} aria-label="Visitor date range">
          <option value={1}>Today</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </div>
      <div className="visitorCountryGrid">
        {countryOptions.length ? countryOptions.map((row: any) => <button type="button" key={row.code}
          className={'visitorCountryCard' + (filters.country === row.code ? ' active' : '')}
          onClick={() => chooseCountry(row.code)}>
          <span>{flag(row.code)}</span>
          <b>{row.name}</b>
          <small>{Number(row.visitors || 0)} visitor{Number(row.visitors || 0) === 1 ? '' : 's'} · {Number(row.page_views || 0)} views</small>
        </button>) : <p className="muted">No visitor data yet. Open the public website in another browser, then refresh this page.</p>}
      </div>
    </div>

    <div className="chGrid2" style={{ marginBottom: 16 }}>
      <div className="card">
        <h2>Most popular vehicles</h2>
        {(data?.popularVehicles || []).length ? (data?.popularVehicles || []).map((row: any) => <div className="chFact" key={row.vehicle_id}>
          <span><a href={row.href} target="_blank">{row.title}</a>{row.stock_no ? ` · ${row.stock_no}` : ''}</span>
          <small className="muted">{Number(row.page_views || 0)} views · {Number(row.visitors || 0)} visitors</small>
        </div>) : <p className="muted">No vehicle-page traffic in this period.</p>}
      </div>
      <div className="card">
        <h2>Traffic sources and devices</h2>
        <div className="chGrid2">
          <div><b>Sources</b>{(data?.sources || []).slice(0, 6).map((row: any) => <p key={row.label} className="muted">{row.label}: {Number(row.visitors || 0)}</p>)}</div>
          <div><b>Devices</b>{(data?.devices || []).map((row: any) => <p key={row.label} className="muted">{row.label}: {Number(row.visitors || 0)}</p>)}</div>
        </div>
        <p className="muted" style={{ marginTop: 10 }}>Country is an estimate from hosting headers or an IP lookup. Anonymous visitors are never matched to a WhatsApp identity automatically.</p>
      </div>
    </div>

    <div className="chTools" style={{ marginBottom: 12 }}>
      <label className="wide">Search country, page, source, device or interest
        <input value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') setPage(1); }} placeholder="e.g. Kenya, /vehicles, Toyota, WhatsApp" />
      </label>
      <label>Country
        <select value={filters.country} onChange={(event) => { setFilters({ ...filters, country: event.target.value }); setPage(1); }}>
          <option value="">All countries</option>
          {countryOptions.map((row: any) => <option key={row.code} value={row.code}>{row.name}</option>)}
        </select>
      </label>
      <label>Interest
        <select value={filters.intent} onChange={(event) => { setFilters({ ...filters, intent: event.target.value }); setPage(1); }}>
          <option value="">All interests</option>
          {(data?.intents || []).map((row: any) => <option key={row.intent} value={row.intent}>{INTENTS[row.intent] || row.intent} ({Number(row.visitors || 0)})</option>)}
        </select>
      </label>
      <button type="button" className="btn" onClick={() => { setPage(1); void load(); }}>Search</button>
    </div>

    {message ? <p className="error">{message}</p> : null}
    <p className="muted">{Number(data?.total || 0).toLocaleString()} visit session(s) · page {Number(data?.page || page)}</p>
    <div className="visitorList">
      {(data?.visitors || []).map((row: any) => <article className="visitorCard" key={row.id}>
        <div className="visitorCardHead">
          <div>
            <span className="visitorFlag">{flag(row.country_code)}</span>
            <b>{row.country_name || 'Unknown country'}</b>
            <small>{row.visitor_label} · {row.device_type || 'device unknown'} · {row.browser || 'browser unknown'}</small>
          </div>
          <span className="badge">{INTENTS[row.intent] || row.intent || 'Browsing'}</span>
        </div>
        <div className="visitorIntent">
          <b>What they want</b>
          <p>{fullPath(row)}</p>
        </div>
        <div className="visitorMeta">
          <span><b>Last seen</b>{when(row.last_seen)}</span>
          <span><b>First seen</b>{when(row.first_seen)}</span>
          <span><b>Views</b>{Number(row.page_views || 0)}</span>
          <span><b>Source</b>{row.referrer_host || 'Direct / app'}</span>
          <span><b>Country source</b>{row.country_source || 'unknown'}</span>
          <span><b>Locale</b>{row.browser_locale || '-'}</span>
        </div>
        {row.recent_paths?.length ? <div className="visitorPaths"><b>Recent pages</b><span>{row.recent_paths.join(' → ')}</span></div> : null}
      </article>)}
      {!busy && !(data?.visitors || []).length ? <div className="card"><p className="muted">No visitors match these filters.</p></div> : null}
    </div>
    <div className="pager">
      <button type="button" className="miniBtn" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button>
      <span className="muted">page {page}</span>
      <button type="button" className="miniBtn" disabled={page * 50 >= Number(data?.total || 0)} onClick={() => setPage((current) => current + 1)}>Next</button>
    </div>
    <div className="card" style={{ marginTop: 16 }}>
      <h2>Customer list with country and buying intent</h2>
      <p className="muted">For identified WhatsApp, Messenger and website customers, use Customer History. It shows each customer’s country, current vehicle, budget, destination, buying stage, notes and complete conversation history.</p>
      <a className="btn" href="/admin/customer-history">Open full customer list</a>
    </div>
  </>;
}
