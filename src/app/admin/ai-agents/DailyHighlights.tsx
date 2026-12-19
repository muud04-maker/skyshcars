'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw, Search, Star } from 'lucide-react';

type HighlightCandidate = {
  id: number; stock_no: string; category: string; brand: string; model: string; trim_name?: string;
  model_year?: number; price_usd: number; highlighted: boolean; cover_url?: string;
};

const label = (value: string) => value === 'car' ? 'Car' : value === 'motorcycle' ? 'Motorcycle' : 'Machinery';

export default function DailyHighlights({ onChanged }: { onChanged: () => void }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ list: HighlightCandidate[]; total: number; selectedCount: number; limit: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    const result = await fetch('/api/admin/ai-agents?' + new URLSearchParams({
      view: 'highlights', q: search, category, page: String(page), limit: '20',
    }), { cache: 'no-store' });
    const json = await result.json();
    if (!result.ok) throw new Error(json.error || 'Unable to load highlight candidates');
    setData(json);
  }

  useEffect(() => {
    let active = true;
    setError('');
    void load().catch((e: any) => { if (active) setError(e.message || 'Unable to load highlight candidates'); });
    return () => { active = false; };
  }, [search, category, page]);

  async function choose(vehicle: HighlightCandidate) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/admin/ai-agents', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: vehicle.highlighted ? 'highlight_remove' : 'highlight_add', id: vehicle.id }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to update the daily highlight');
      setNotice(vehicle.highlighted ? 'Removed from the daily homepage rotation.' : 'Added to the daily homepage rotation.');
      await load();
      onChanged();
    } catch (e: any) { setError(e.message || 'Unable to update the daily highlight'); }
    finally { setBusy(false); }
  }

  return <section className="agentPanel">
    <div className="agentSectionHead">
      <div>
        <h2><CalendarDays size={19}/> Daily homepage highlights</h2>
        <p>Select available cars, motorcycles, or machinery. The homepage rotates the selected eligible units automatically every day using MySQL only, with no paid AI call.</p>
      </div>
      <button className="agentButton secondary" disabled={busy} onClick={() => { setError(''); void load().catch((e: any) => setError(e.message)); }}><RefreshCw size={15}/> Refresh</button>
    </div>
    {error && <p className="agentAlert error" role="alert">{error}</p>}
    {notice && <p className="agentAlert success" role="status">{notice}</p>}
    <form className="workFilters" onSubmit={e => { e.preventDefault(); setPage(1); setSearch(query.trim()); }}>
      <label>Find a vehicle<input value={query} onChange={e => setQuery(e.target.value)} placeholder="Stock number, brand, model or year"/></label>
      <label>Vehicle type<select value={category} onChange={e => { setCategory(e.target.value); setPage(1); }}><option value="">Cars, motorcycles &amp; machinery</option><option value="car">Cars</option><option value="motorcycle">Motorcycles</option><option value="machinery">Heavy machinery</option></select></label>
      <button className="agentButton" type="submit" disabled={busy}><Search size={15}/> Search</button>
    </form>
    <p className="agentMuted">{data?.selectedCount || 0} selected for the automatic daily rotation. Units without an approved exact photo, a positive USD price, or Available status are excluded automatically.</p>
    <div className="agentTableWrap">
      <table className="agentTable">
        <thead><tr><th>Vehicle</th><th>Category</th><th>Final USD price</th><th>Exact photo</th><th>Homepage</th><th>Control</th></tr></thead>
        <tbody>
          {(data?.list || []).map(vehicle => <tr key={vehicle.id}>
            <td><b>{[vehicle.model_year, vehicle.brand, vehicle.model, vehicle.trim_name].filter(Boolean).join(' ')}</b><small>{vehicle.stock_no}</small></td>
            <td>{label(vehicle.category)}</td>
            <td>${Number(vehicle.price_usd).toLocaleString('en-US')}</td>
            <td>{vehicle.cover_url ? <img src={vehicle.cover_url} alt="" width={72} height={50} style={{ width: 72, height: 50, objectFit: 'cover', borderRadius: 7 }}/> : 'Missing'}</td>
            <td><span className={'agentState ' + (vehicle.highlighted ? 'on' : '')}>{vehicle.highlighted ? 'In daily rotation' : 'Not selected'}</span></td>
            <td><button className={'agentButton ' + (vehicle.highlighted ? 'secondary' : '')} disabled={busy} onClick={() => void choose(vehicle)}><Star size={14}/>{vehicle.highlighted ? 'Remove' : 'Highlight daily'}</button></td>
          </tr>)}
          {data && !data.list.length && <tr><td colSpan={6}>No eligible vehicles match this search.</td></tr>}
          {!data && <tr><td colSpan={6}>Loading eligible vehicles…</td></tr>}
        </tbody>
      </table>
    </div>
    <div className="workPagination">
      <span>{data?.total ?? 0} eligible vehicles · Page {page}</span>
      <div className="agentActions">
        <button className="agentButton secondary" disabled={page === 1 || busy} onClick={() => setPage(value => value - 1)}><ChevronLeft size={15}/> Previous</button>
        <button className="agentButton secondary" disabled={!data || page * data.limit >= data.total || busy} onClick={() => setPage(value => value + 1)}>Next <ChevronRight size={15}/></button>
      </div>
    </div>
  </section>;
}
