'use client';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type FxCurrencyInfo = { code: string; name: string; region: string };
export type FxSnapshotClient = { base: string; rates: Record<string, number>; source: string; as_of: string | null; fetched_at: string; stale: boolean; currencies: FxCurrencyInfo[] };
type Ctx = { code: string; setCode: (c: string) => void; snapshot: FxSnapshotClient | null; loading: boolean; error: string };
const CurrencyContext = createContext<Ctx>({ code: 'USD', setCode: () => {}, snapshot: null, loading: true, error: '' });
const KEY = 'sky_fx_currency_v1';

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [code, setCodeState] = useState('USD');
  const [snapshot, setSnapshot] = useState<FxSnapshotClient | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    try { const saved = localStorage.getItem(KEY); if (saved) setCodeState(saved); } catch {}
    let stopped = false;
    async function load() {
      try {
        const r = await fetch('/api/fx/rates', { cache: 'no-store' });
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error || 'Rates unavailable');
        if (!stopped) { setSnapshot(j); setError(''); }
      } catch (e: any) { if (!stopped) setError('Rates unavailable right now'); }
      finally { if (!stopped) setLoading(false); }
    }
    load(); const timer = setInterval(load, 30 * 60 * 1000);
    return () => { stopped = true; clearInterval(timer); };
  }, []);
  const setCode = (c: string) => { setCodeState(c); try { localStorage.setItem(KEY, c); } catch {} };
  const value = useMemo(() => ({ code, setCode, snapshot, loading, error }), [code, snapshot, loading, error]);
  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency() { return useContext(CurrencyContext); }

export function CurrencySwitcher() {
  const { code, setCode, snapshot, loading, error } = useCurrency();
  const list = snapshot?.currencies || [{ code: 'USD', name: 'US Dollar', region: 'Base' }];
  const title = error ? error : snapshot ? `Approximate conversion. 1 USD = ${snapshot.rates[code] || 1} ${code}. Source: ${snapshot.source}${snapshot.as_of ? ' — ' + snapshot.as_of : ''}${snapshot.stale ? ' (stale)' : ''}. Final vehicle price is confirmed in USD.` : 'Loading exchange rates…';
  return <label className="currencySwitch" title={title}>
    <span className="currencySwitchLabel">Currency</span>
    <select aria-label="Display currency (approximate conversion)" value={code} onChange={e => setCode(e.target.value)}>
      <option value="USD">USD — US Dollar</option>
      {['Africa', 'Middle East'].map(region => <optgroup key={region} label={region}>
        {list.filter(c => c.region === region).map(c => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
      </optgroup>)}
    </select>
    {loading ? <small>…</small> : null}
  </label>;
}

export function CurrencyPrice({ usd }: { usd: number | string | null | undefined }) {
  const { code, snapshot } = useCurrency();
  const n = Number(usd);
  if (!Number.isFinite(n) || n <= 0) return <>Price on request</>;
  const base = '$' + n.toLocaleString('en-US');
  if (code === 'USD' || !snapshot) return <>{base}</>;
  const rate = Number(snapshot.rates?.[code] || 0);
  if (!rate) return <>{base}</>;
  const value = n * rate;
  let local = '';
  try { local = new Intl.NumberFormat('en-US', { style: 'currency', currency: code, currencyDisplay: 'code', maximumFractionDigits: value >= 100 ? 0 : 2 }).format(value); }
  catch { local = code + ' ' + value.toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  return <span title={`Approximate conversion at 1 USD = ${rate} ${code}${snapshot.stale ? ' (stale cache)' : ''}. Official Sky Cars price is USD.`}>
    {local} <small className="fxBase">≈ {base} USD</small>
  </span>;
}
