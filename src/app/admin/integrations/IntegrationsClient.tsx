'use client';
import { useEffect, useState } from 'react';
function dt(v: any) { return v ? new Date(String(v).replace(' ', 'T')).toLocaleString() : 'Never'; }
export default function IntegrationsClient() {
  const [d, setD] = useState<any>(null); const [msg, setMsg] = useState('');
  async function load() {
    const [a, b, c] = await Promise.all([
      fetch('/api/admin/ai-automation', { cache: 'no-store' }),
      fetch('/api/admin/readiness', { cache: 'no-store' }),
      fetch('/api/admin/social', { cache: 'no-store' }),
    ]);
    const j = await a.json().catch(() => ({})); if (!a.ok) { setMsg(j.error || 'Could not load integration health'); return; }
    setD({ ai: j, readiness: await b.json().catch(() => null), social: await c.json().catch(() => null) });
  }
  useEffect(() => { void load(); }, []);
  if (!d) return <p>{msg || 'Loading integration health…'}</p>;
  const ai = d.ai; const fb = ai.facebook || {}; const tg = ai.telegram?.connection || {}; const gr = ai.whatsapp?.groups?.bridge || {}; const wc = ai.whatsapp?.cloud || {};
  const ready = d.readiness || {}; const checks = (ready.checks || []);
  return <>
    <section className="stats">
      <div className="stat"><b>{fb.connected ? 'Connected' : 'Not connected'}</b><span>Facebook Page — {fb.pageName || '—'}</span></div>
      <div className="stat"><b>{fb.publicationReady ? 'Verified' : fb.publicationReadiness || 'Not verified'}</b><span>Facebook publication permission</span></div>
      <div className="stat"><b>{tg.state || 'unknown'}</b><span>Telegram bot — @{tg.bot?.username || '—'}</span></div>
      <div className="stat"><b>{gr.status || 'never'}</b><span>WhatsApp bridge</span></div>
      <div className="stat"><b>{wc.configured ? 'Configured' : 'Missing'}</b><span>WhatsApp Cloud API</span></div>
      <div className="stat"><b>{ready.summary ? (ready.summary.ok ?? 0) + ' ok / ' + (ready.summary.fail ?? 0) + ' fail' : '—'}</b><span>Readiness checks</span></div>
    </section>
    <section className="card">
      <h2>Credential status (no secret values)</h2>
      <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Integration</th><th>Status</th><th>Last verification</th><th>Failure / expiry</th></tr></thead><tbody>
        <tr><td>Facebook Page token</td><td>{fb.connected ? 'connected' : 'failed'} · publication {fb.publicationReady ? 'ready (verified)' : (fb.publicationReadiness || 'not verified')}</td><td>{ready.checkedAt ? dt(ready.checkedAt) : '—'}</td><td>{fb.expiresAt ? 'expires ' + dt(fb.expiresAt) : 'never expires (expires_at=0)'} · missing scopes: {(fb.missingScopes || []).join(', ') || 'none'} · {(fb.warnings || []).join(' ')}</td></tr>
        <tr><td>Telegram bot &amp; webhook</td><td>{tg.state || 'unknown'} · {tg.bot?.username ? '@' + tg.bot.username : '—'}</td><td>{dt(tg.checked_at)}</td><td>{tg.webhook?.last_error_message || 'no webhook error'} · pending {tg.webhook?.pending_update_count ?? 0}</td></tr>
        <tr><td>WhatsApp Cloud API</td><td>{wc.configured ? 'configured' : 'missing'} · signature {wc.signatureMode || '—'}</td><td>env + last readiness check</td><td>token names present: {JSON.stringify(wc.accessTokenNamesPresent || {})}</td></tr>
        <tr><td>WhatsApp Group Reader bridge</td><td>{gr.status || 'never'} · heartbeat {dt(gr.last_heartbeat_at)}</td><td>{dt(gr.last_heartbeat_at)}</td><td>{gr.status === 'qr_required' ? 'QR pairing required (local computer must be on)' : gr.status === 'online' ? 'online' : 'bridge not online'}</td></tr>
        <tr><td>DeepSeek</td><td>{JSON.stringify(ready.ai || ready.summary?.ai || {})}</td><td>{ready.checkedAt ? dt(ready.checkedAt) : '—'}</td><td>configured from DEEPSEEK_API_KEY · deepseek-flash</td></tr>
        <tr><td>Hostinger cron</td><td>last automation check {dt(ai.stats?.lastTelegramSuccess)}</td><td>{dt(ai.checkedAt)}</td><td>minute cron runs /api/cron/ai-replies and /api/cron/automation</td></tr>
      </tbody></table></div>
    </section>
    <section className="card">
      <h2>All readiness checks</h2>
      <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Area</th><th>Check</th><th>Status</th><th>Detail</th><th>Needs</th></tr></thead>
        <tbody>{checks.map((x: any) => <tr key={x.id}><td>{x.area}</td><td>{x.label}{x.link ? <a href={x.link}> — open</a> : null}</td><td>{x.status}</td><td>{x.detail}</td><td>{(x.needs || []).join(', ')}</td></tr>)}</tbody></table></div>
    </section>
  </>;
}
