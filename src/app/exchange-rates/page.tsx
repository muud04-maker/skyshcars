import type { Metadata } from 'next';
import { getFxSnapshot, FX_CURRENCIES } from '../../lib/fx-rates';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Exchange rates for Africa & the Middle East | Sky Cars', description: 'Live USD reference exchange rates for African and Middle Eastern currencies, with a vehicle price converter on every Sky Cars listing.' };

function fmt(n: number) { return n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 2 : 4 }); }

export default async function ExchangeRatesPage() {
  let snap: any = null; let err = '';
  try { snap = await getFxSnapshot(); } catch { err = 'Exchange rates are temporarily unavailable. Please try again shortly.'; }
  const regions = ['Africa', 'Middle East'] as const;
  return <main className="pageVehicles">
    <section className="catalogHero"><div><span className="eyebrow">CURRENCY GUIDE</span><h1>USD exchange rates for Africa &amp; the Middle East</h1>
      <p>Choose your currency in the site header to see approximate vehicle prices in your local currency. Sky Cars confirms every vehicle price in USD.</p></div></section>
    {err && <section className="card"><p>{err}</p></section>}
    {snap && <>
      <section className="card"><b>1 US dollar =</b> <span className="muted">Source: {snap.source} · Provider updated: {snap.as_of || 'unknown'} · Fetched: {new Date(snap.fetched_at).toLocaleString('en-GB', { timeZone: 'UTC' })} UTC{snap.stale ? ' · cached — may be outdated' : ''}</span>
        <p className="muted">These are indicative daily reference rates, not a guaranteed exchange rate or payment quote. Vehicle prices and confirmed quotes are in USD.</p></section>
      <div className="fxRatesGrid">{regions.map(region => <section className="card" key={region}><h2>{region}</h2>
        <table className="fxRatesTable"><tbody>{FX_CURRENCIES.filter(c => c.region === region && Number(snap.rates[c.code]) > 0).map(c => <tr key={c.code}>
          <td><b>{c.code}</b> <span className="muted">{c.name}</span></td><td>{fmt(Number(snap.rates[c.code]))}</td>
        </tr>)}</tbody></table></section>)}</div>
      <section className="card"><a className="btn" href="/vehicles">Browse vehicles</a> <a className="btn" href="/api/fx/rates">Open rates JSON</a></section>
    </>}
  </main>;
}
