'use client';
import { useEffect, useMemo, useState } from 'react';

function dt(v: any) { return v ? new Date(String(v).replace(' ', 'T')).toLocaleString() : 'Never'; }
function money(v: any) { const n = Number(v); return Number.isFinite(n) && n > 0 ? '$' + n.toLocaleString('en-US') : '—'; }

export default function AiAutomationClient() {
  const [data, setData] = useState<any>(null);
  const [readiness, setReadiness] = useState<any>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [tg, setTg] = useState<any>({});
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sup, setSup] = useState({ phone: '', display_name: '', enabled: true, verification_status: 'unverified', verification_note: '' });

  async function load() {
    const [a, b] = await Promise.all([
      fetch('/api/admin/ai-automation', { cache: 'no-store' }),
      fetch('/api/admin/readiness', { cache: 'no-store' }).catch(() => null),
    ]);
    const j = await a.json().catch(() => ({}));
    if (!a.ok) { setMessage(j.error || 'Could not load AI Automation'); return; }
    setData(j); setTg(j.telegram?.settings || {});
    if (b?.ok) setReadiness(await b.json().catch(() => null));
  }
  useEffect(() => { void load(); }, []);

  async function call(url: string, body: any, okText: string) {
    setBusy(url); setMessage('');
    try {
      const r = await fetch(url, { method: body?.__method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      setMessage(r.ok ? okText : (j.error || 'Operation failed'));
    } catch (e: any) { setMessage(String(e?.message || e)); }
    setBusy(''); await load();
  }
  const saveTelegram = () => call('/api/admin/telegram', { ...tg, __method: 'PATCH' }, 'Telegram automation settings saved.');
  const pause = (paused: boolean) => call('/api/admin/ai-automation', { action: 'pause', paused }, paused ? 'All automation paused. Queues will hold until resumed.' : 'Automation resumed.');
  const tgAction = async (action: string, text: string) => call('/api/admin/telegram', { action }, text);
  const queueAction = (action: string, id: number, text: string) => call('/api/admin/imports/group', { action, id, options: { sellNow: true, publishFacebook: false } }, text);
  const fbPublish = (vehicleId: number) => call('/api/admin/social', { channel: 'facebook', vehicle_id: vehicleId }, 'Facebook publication requested (duplicate protection applies).');
  const addSupplier = async () => { await call('/api/admin/group-reader', { action: 'save_supplier', ...sup }, 'WhatsApp supplier source saved.'); setSup({ phone: '', display_name: '', enabled: true, verification_status: 'unverified', verification_note: '' }); };
  const toggleSupplier = (s: any) => call('/api/admin/group-reader', { action: 'save_supplier', id: s.id, phone: s.phone, display_name: s.display_name, enabled: !s.enabled, verification_status: s.verification_status, verification_note: s.verification_note, notes: s.notes }, s.enabled ? 'Supplier source disabled.' : 'Supplier source enabled.');

  const queue = useMemo(() => {
    const rows = data?.queue || [];
    const q = search.trim().toLowerCase();
    return rows.filter((i: any) => (sourceFilter === 'all' || i.source === sourceFilter) && (!q || [i.text, i.brand, i.model, i.stock_no, i.group, i.sender].join(' ').toLowerCase().includes(q)));
  }, [data, search, sourceFilter]);

  if (!data) return <p>Loading automation overview…</p>;
  const s = data.stats || {}; const t = data.telegram || {}; const w = data.whatsapp || {}; const gr = w.groups || {}; const f = data.facebook || {}; const as = data.agentSupervision || {};
  const bridgeState = gr.bridge?.status || 'never';
  const bridgeOnline = !!gr.online;
  const integrationChecks = (readiness?.checks || []).filter((c: any) => /WhatsApp|Facebook|DeepSeek|Telegram|Group Reader|cron|AI provider/i.test(String(c.area || '') + ' ' + String(c.label || '') + ' ' + String(c.id || '')));

  return <>
    {data.paused && <div className="status" style={{ border: '2px solid #b45309' }}><b>AI automation is PAUSED.</b> Telegram queue processing, bridge ingestion and automatic supervision are held. <button className="agentButton" onClick={() => pause(false)}>Resume automation</button></div>}
    {message && <div className="status"><b>{message}</b></div>}

    <section className="stats">
      <div className="stat"><b>{s.importedToday ?? 0}</b><span>Imported today</span></div>
      <div className="stat"><b>{s.pending ?? 0}</b><span>Pending review</span></div>
      <div className="stat"><b>{s.approved ?? 0}</b><span>Published to website</span></div>
      <div className="stat"><b>{s.failedPublications ?? 0}</b><span>Failed publications</span></div>
      <div className="stat"><b>{s.duplicateSignals ?? 0}</b><span>Duplicate signals</span></div>
      <div className="stat"><b>{s.lastTelegramSuccess ? dt(s.lastTelegramSuccess) : 'Never'}</b><span>Last Telegram success</span></div>
    </section>

    <div className="settingsGrid">
      <div className="card">
        <div className="sectionHead"><div><h2>Telegram</h2><p>@{t.connection?.bot?.username || '—'} · {t.connection?.group?.title || 'source group'} · state: <b>{t.connection?.state || 'unknown'}</b> · checked {dt(t.connection?.checked_at)}</p></div><span className={'badge ' + (t.connection?.state === 'connected' ? '' : 'pending')}>{t.connection?.state || 'unknown'}</span></div>
        <p>Webhook pending: {t.connection?.webhook?.pending_update_count ?? '—'} · last error: {t.connection?.webhook?.last_error_message || 'none'} · photos {t.photos?.processed || 0}/{t.photos?.total || 0} processed · failed jobs {t.counts?.failed_jobs || 0}.</p>
        <div className="agentActions">
          <button className="agentButton secondary" disabled={!!busy} onClick={() => tgAction('probe', 'Telegram connection probed.')}>Probe connection</button>
          <button className="agentButton secondary" disabled={!!busy} onClick={() => tgAction('process_queue', 'Telegram queue processed.')}>Process queue</button>
          <button className="agentButton secondary" disabled={!!busy} onClick={() => tgAction('retry', 'Telegram retries processed.')}>Retry failures</button>
          <a className="agentButton secondary" href="/admin/telegram">Open Telegram detail</a>
        </div>
        <div className="automationToggle"><label><input type="checkbox" checked={!!tg.enabled} onChange={e => setTg({ ...tg, enabled: e.target.checked })} /> enabled</label>
          <label><input type="checkbox" checked={!!tg.auto_publish} onChange={e => setTg({ ...tg, auto_publish: e.target.checked })} /> auto website publish</label>
          <label><input type="checkbox" checked={!!tg.auto_approve_new} onChange={e => setTg({ ...tg, auto_approve_new: e.target.checked })} /> auto-approve complete new listings</label>
          <label><input type="checkbox" checked={!!tg.auto_facebook} onChange={e => setTg({ ...tg, auto_facebook: e.target.checked })} /> auto Facebook publish</label></div>
        <p>Approved pricing rule: supplier USD price + fixed markup. Current markup: not configured · confidence threshold {tg.min_extraction_confidence ?? '—'}. <button className="agentButton secondary" disabled={!!busy} onClick={saveTelegram}>Save Telegram settings</button></p>
      </div>

      <div className="card">
        <div className="sectionHead"><div><h2>WhatsApp supplier source</h2><p>Bridge state: <b>{bridgeState}</b> · heartbeat {dt(gr.bridge?.last_heartbeat_at)} · groups visible {gr.bridge?.visible_groups ?? '—'}</p></div><span className={'badge ' + (bridgeOnline ? '' : 'pending')}>{bridgeOnline ? 'online' : bridgeState}</span></div>
        {bridgeState === 'qr_required' && <p><b>WhatsApp linking required.</b> The local bridge is running but this WhatsApp account is not linked yet. Scan the QR on the computer (see the bridge QR page, token in tools/whatsapp-group-bridge/.env) then this dashboard will switch to online.</p>}
        <p>The bridge is a local desktop dependency: it only runs while this computer and the reader process stay on.</p>
        {(w.supplier_sources || []).map((x: any) => <div key={x.id} style={{ margin: '6px 0' }}>
          <b>{x.display_name || x.phone}</b> · +{x.phone} · <span className={'badge ' + (x.verification_status === 'verified' ? '' : 'pending')}>{x.verification_status}</span> · {x.enabled ? 'enabled' : 'disabled'} · last seen {dt(x.last_seen_at)}
          <button className="agentButton secondary" disabled={!!busy} onClick={() => toggleSupplier(x)}>{x.enabled ? 'Disable' : 'Enable'}</button>
        </div>)}
        <div className="agentCommand"><label>Add authorized supplier contact (international digits)<input value={sup.phone} onChange={e => setSup({ ...sup, phone: e.target.value })} placeholder="e.g. 8618587586441" /></label>
          <label>Display name<input value={sup.display_name} onChange={e => setSup({ ...sup, display_name: e.target.value })} /></label>
          <label>Verification<select value={sup.verification_status} onChange={e => setSup({ ...sup, verification_status: e.target.value })}><option value="unverified">unverified</option><option value="verified">verified</option></select></label>
          <button className="agentButton secondary" disabled={!!busy || !sup.phone} onClick={addSupplier}>Save supplier source</button>
        </div>
        <div className="agentActions"><a className="agentButton secondary" href="/admin/group-reader">Open Group Reader / WhatsApp Groups</a>
          <button className="agentButton secondary" disabled={!!busy} onClick={() => call('/api/admin/group-reader', { action: 'request_sync' }, 'Manual group synchronization requested.')}>Request group sync</button></div>
        <p>Group sources: {(w.group_sources || []).map((g: any) => g.group_name + ' (' + (g.enabled ? 'enabled' : 'disabled') + ')').join(' · ') || 'none'}</p>
      </div>

      <div className="card">
        <div className="sectionHead"><div><h2>Facebook publication</h2><p>{f.pageName || '—'} · Page {f.pageId || '—'}</p></div><span className={'badge ' + (f.publicationReady ? '' : 'pending')}>{f.publicationReady ? 'publication ready' : f.publicationReadiness || 'not ready'}</span></div>
        <p>Connected: {String(!!f.connected)} · token debug: {String(!!f.debugAvailable)} · missing scopes: {(f.missingScopes || []).join(', ') || 'none'} · token expiry: {f.expiresAt ? dt(f.expiresAt) : 'never'}. {f.warnings?.length ? 'Warnings: ' + f.warnings.join(' ') : ''}</p>
        <div className="agentActions"><a className="agentButton secondary" href="/admin/social">Open Social Publishing</a></div>
      </div>

      <div className="card">
        <div className="sectionHead"><div><h2>Background worker &amp; AI supervision</h2><p>Hostinger minute cron calls the AI reply queue and automation worker. Local bridge heartbeat is the only desktop dependency.</p></div></div>
        <p>Supervision state: latest Work AI {dt(as.state?.last_work_ai_at)} (used {as.state?.work_ai_count ?? 0}/{as.workDailyCap ?? '—'} today) · latest Supervisor AI {dt(as.state?.last_supervisor_ai_at)} (used {as.state?.supervisor_ai_count ?? 0}/{as.supervisorDailyCap ?? '—'}) · queue {JSON.stringify(as.pending || {})}.</p>
        <p>Policy: auto-coaching {String(!!data.policy?.auto_coaching)} · auto-dispatch {String(!!data.policy?.auto_dispatch)} · auto-approve high {String(!!data.policy?.auto_approve_high)} · hold {String(!!data.policy?.supervisor_hold)} · Work cooldown {data.policy?.work_cooldown_minutes} min/cap {data.policy?.work_daily_cap} · Supervisor cooldown {data.policy?.supervisor_cooldown_minutes} min/cap {data.policy?.supervisor_daily_cap}.</p>
        <div className="agentActions"><a className="agentButton secondary" href="/admin/ai-agents/work">Work Agent workspace</a><a className="agentButton secondary" href="/admin/ai-agents/supervisor">Supervisor workspace</a>
          <button className="agentButton secondary" disabled={!!busy} onClick={() => pause(!data.paused)}>{data.paused ? 'Resume all automation' : 'Pause all automation'}</button></div>
      </div>
    </div>

    <section className="card">
      <div className="sectionHead"><div><h2>Vehicle import queue</h2><p>{queue.length} shown of {data.queue?.length || 0}. Review imported vehicles, original photos, source message, validation and publication status.</p></div></div>
      <div className="agentCommand"><label>Search<input value={search} onChange={e => setSearch(e.target.value)} placeholder="brand, model, stock, sender" /></label>
        <label>Source<select value={sourceFilter} onChange={e => setSourceFilter(e.target.value)}><option value="all">all sources</option><option value="telegram">Telegram</option><option value="whatsapp_group">WhatsApp group / supplier</option></select></label></div>
      <div className="agentTableWrap"><table className="agentTable">
        <thead><tr><th>Import</th><th>Source / sender</th><th>Extracted vehicle</th><th>Price</th><th>Validation</th><th>Website</th><th>Facebook</th><th>Photos</th><th>Controls</th></tr></thead>
        <tbody>{queue.map((i: any) => <tr key={i.id}>
          <td><b>IMP-{i.id}</b><small>{dt(i.received_at)}</small></td>
          <td>{i.source === 'telegram' ? 'Telegram' : 'WhatsApp'}<small>{i.group || ''}<br />{i.sender || ''}</small></td>
          <td><b>{[i.model_year, i.brand, i.model].filter(Boolean).join(' ') || '—'}</b><small>{[i.category, i.engine, i.fuel_type, i.transmission, i.mileage_km ? Number(i.mileage_km).toLocaleString() + ' km' : null, i.condition].filter(Boolean).join(' · ')}<br />stock {i.stock_no || '—'} · vehicle #{i.vehicle_id || '—'}</small><details><summary>Original message</summary><pre style={{ whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto' }}>{i.text || '(no text)'}</pre></details></td>
          <td>Source {money(i.source_price)} {i.currency || ''}<br /><b>Advertised {money(i.advertised_price)}</b></td>
          <td>{i.review_status} · {i.match_status || '—'}<small>dup {i.duplicate_risk ?? '—'} · conf {i.extraction_confidence ?? '—'}<br />{(i.validation || []).slice(0, 3).join('; ')}</small></td>
          <td>{i.approved_vehicle_id ? 'published #' + i.approved_vehicle_id : i.vehicle_id ? 'vehicle #' + i.vehicle_id : 'not published'}</td>
          <td>{i.facebook ? <span>{i.facebook.status}<small>{i.facebook.external_id || i.facebook.details || ''}</small></span> : 'not posted'}</td>
          <td>{(i.media || []).slice(0, 4).map((m: any) => <a key={m.id} href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt="source photo" width={48} height={48} style={{ objectFit: 'cover', marginRight: 3 }} /></a>)}<small>{i.media_count || 0} photo(s)</small></td>
          <td><div className="agentActions">
            {i.review_status === 'pending' && <button className="agentButton" disabled={!!busy} onClick={() => queueAction('approve', i.id, 'Vehicle approved and published to website.')}>Approve &amp; website</button>}
            {i.review_status === 'pending' && <button className="agentButton secondary" disabled={!!busy} onClick={() => queueAction('reject', i.id, 'Import rejected.')}>Reject</button>}
            {i.review_status === 'pending' && <button className="agentButton secondary" disabled={!!busy} onClick={() => queueAction('reextract', i.id, 'Extraction retried.')}>Re-extract</button>}
            {i.vehicle_id && <button className="agentButton secondary" disabled={!!busy} onClick={() => fbPublish(i.vehicle_id)}>Retry Facebook</button>}
          </div></td>
        </tr>)}{!queue.length && <tr><td colSpan={9}>No vehicle import items match this filter.</td></tr>}</tbody>
      </table></div>
    </section>

    <section className="card">
      <div className="sectionHead"><div><h2>Integrations &amp; credentials health</h2><p>Live readiness checks; no secret values are shown.</p></div></div>
      <div className="agentTableWrap"><table className="agentTable">
        <thead><tr><th>Integration / check</th><th>Status</th><th>Detail</th></tr></thead>
        <tbody>{integrationChecks.map((c: any) => <tr key={c.id}><td>{c.area} — {c.label}</td><td>{c.status}</td><td>{c.detail}</td></tr>)}
          {!integrationChecks.length && <tr><td colSpan={3}>Readiness checks unavailable.</td></tr>}</tbody>
      </table></div>
      <p>Summary: {JSON.stringify(readiness?.summary || {})}. Token expiry known: Facebook {f.expiresAt ? dt(f.expiresAt) : 'never (expires_at=0)'}; WhatsApp tokens non-expiring system-user token; Telegram bot no expiry.</p>
    </section>
  </>;
}
