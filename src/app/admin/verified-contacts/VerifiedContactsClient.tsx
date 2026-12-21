'use client';
import { useEffect, useMemo, useState } from 'react';

const CATS = ['car', 'motorcycle', 'truck', 'van', 'bus', 'machinery'];
const PRICE_RULE = 'Use the supplier-extracted USD price exactly; no automatic markup.';
const blank = (): any => ({ id: 0, conversation_id: '', phone: '', contact_name: '', supplier_name: '', authorization_status: 'verified', active: true, auto_website: false, auto_facebook: false, review_mode: 'manual', category_permissions: [...CATS], pricing_rule: PRICE_RULE, notes: '' });
const fmt = (v: any) => v ? new Date(String(v).replace(' ', 'T')).toLocaleString() : '—';
const num = (v: any) => Number(v || 0);

export default function VerifiedContactsClient() {
  const [data, setData] = useState<any>({ contacts: [], candidates: [] });
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<any>(blank());
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<any>({});

  async function load(qv = q) {
    const r = await fetch('/api/admin/verified-contacts' + (qv ? '?q=' + encodeURIComponent(qv) : ''), { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setData(j); else setMsg(j.error || 'Could not load Verified Contacts');
  }
  useEffect(() => { void load(); const t = setInterval(() => { void load(); }, 15000); return () => clearInterval(t); }, []);

  async function act(body: any, ok: string) {
    setBusy(true); setMsg('');
    const r = await fetch('/api/admin/verified-contacts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    setMsg(r.ok ? (j.note || ok) : (j.error || 'Action failed'));
    await load();
    return r.ok ? j : null;
  }

  function pickConversation(v: string) {
    const c = data.candidates.find((x: any) => String(x.conversation_id) === v);
    if (!c) { setForm(blank()); return; }
    setForm({ ...blank(), conversation_id: c.conversation_id, phone: String(c.external_user_id || '').replace(/\D/g, ''), contact_name: c.contact_name || '', supplier_name: c.contact_name || '' });
    setEditing(false);
  }
  function editContact(c: any) {
    setEditing(true);
    setForm({ ...blank(), ...c, conversation_id: c.conversation_id || '', category_permissions: Array.isArray(c.category_permissions) ? c.category_permissions : CATS, active: !!c.active, auto_website: !!c.auto_website, auto_facebook: !!c.auto_facebook });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function toggleCat(cat: string) { setForm((f: any) => ({ ...f, category_permissions: f.category_permissions.includes(cat) ? f.category_permissions.filter((x: string) => x !== cat) : [...f.category_permissions, cat] })); }
  async function save(e: any) {
    e.preventDefault();
    const body = { ...form, action: 'save_contact', conversation_id: form.conversation_id ? Number(form.conversation_id) : null };
    const j = await act(body, editing ? 'Verified contact updated.' : 'Verified contact added.');
    if (j) { setForm(blank()); setEditing(false); }
  }
  async function flip(c: any, field: string) { await act({ ...c, action: 'save_contact', [field]: !c[field] }, field === 'auto_website' ? 'Automatic website publishing changed.' : 'Automatic Facebook publishing changed.'); }
  async function setActive(c: any, active: boolean) { await act({ action: 'set_active', id: c.id, active }, active ? 'Supplier enabled.' : 'Supplier paused. New automatic publications are blocked immediately.'); }
  async function revoke(c: any) { if (!confirm('Remove publishing authorization for ' + (c.supplier_name || c.contact_name) + '? The history stays, but this phone will no longer enter automatic publishing.')) return; await act({ action: 'revoke', id: c.id }, 'Publishing authorization removed.'); }
  async function remove(c: any) { if (!confirm('Remove this Verified Contact record? Imported vehicles and message history stay in the database.')) return; await act({ action: 'remove', id: c.id }, 'Verified Contact removed.'); }
  async function retryBatch(b: any) { await act({ action: 'retry_job', batch_id: b.id }, 'Failed job requeued and processed.'); }
  async function retryFacebook(i: any) { await act({ action: 'retry_facebook', import_item_id: i.id }, 'Facebook retry finished.'); }

  const candidates = useMemo(() => data.candidates || [], [data.candidates]);
  const counts = data.contacts.reduce((a: any, c: any) => { const s = c.stats || {}; a.contacts++; if (c.active && c.authorization_status === 'verified') a.active++; a.pending += num(s.pending_review); a.failed += num(s.failed_jobs); a.facebook += num(s.facebook_sent); a.website += num(s.approved_imports); return a; }, { contacts: 0, active: 0, pending: 0, failed: 0, facebook: 0, website: 0 });

  return <>
    <section className="stats">
      <div className="stat"><b>{counts.contacts}</b><span>Verified contact records</span></div>
      <div className="stat"><b>{counts.active}</b><span>Active suppliers</span></div>
      <div className="stat"><b>{counts.website}</b><span>Website vehicles imported</span></div>
      <div className="stat"><b>{counts.facebook}</b><span>Facebook posts sent</span></div>
      <div className="stat"><b>{counts.pending}</b><span>Pending review</span></div>
      <div className="stat"><b>{counts.failed}</b><span>Failed processing jobs</span></div>
    </section>
    {msg ? <p className="status" role="status">{msg}</p> : null}

    <div className="card">
      <h2>{editing ? 'Edit Verified Contact' : 'Add Verified Contact'}</h2>
      <p className="muted">Select an existing WhatsApp conversation or enter a phone number. Authorization is by phone number only — never by display name.</p>
      <div className="chInline">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search WhatsApp name or number" onKeyDown={(e) => { if (e.key === 'Enter') void load(q); }} />
        <button type="button" className="miniBtn" onClick={() => void load(q)}>Search WhatsApp contacts</button>
      </div>
      <div className="chInline" style={{ marginTop: 8 }}>
        <select value={form.conversation_id || ''} onChange={(e) => pickConversation(e.target.value)} style={{ maxWidth: 520 }}>
          <option value="">Choose a WhatsApp conversation...</option>
          {candidates.map((c: any) => <option key={c.conversation_id} value={c.conversation_id}>{c.contact_name} · +{c.external_user_id} · {c.message_count} messages{c.verified_contact_id ? ' · already verified' : ''}</option>)}
        </select>
        <button type="button" className="miniBtn" onClick={() => { setForm(blank()); setEditing(false); }}>New blank record</button>
      </div>
      <form onSubmit={save} style={{ display: 'grid', gap: 8, marginTop: 10 }}>
        <div className="chInline">
          <label>Contact name <input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} /></label>
          <label>WhatsApp number <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '') })} placeholder="digits only" /></label>
          <label>Supplier name <input value={form.supplier_name} onChange={(e) => setForm({ ...form, supplier_name: e.target.value })} /></label>
        </div>
        <div className="chInline">
          <label>Authorization <select value={form.authorization_status} onChange={(e) => setForm({ ...form, authorization_status: e.target.value })}><option value="verified">Verified / authorized</option><option value="pending">Pending</option><option value="revoked">Revoked</option></select></label>
          <label>Review mode <select value={form.review_mode} onChange={(e) => setForm({ ...form, review_mode: e.target.value })}><option value="manual">Require manual review</option><option value="automatic">Automatic publishing when reliable</option></select></label>
          <label><input type="checkbox" checked={!!form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active</label>
          <label><input type="checkbox" checked={!!form.auto_website} onChange={(e) => setForm({ ...form, auto_website: e.target.checked })} /> Automatic website posting</label>
          <label><input type="checkbox" checked={!!form.auto_facebook} onChange={(e) => setForm({ ...form, auto_facebook: e.target.checked })} /> Automatic Facebook posting</label>
        </div>
        <div><b>Vehicle category permissions</b> {CATS.map((cat) => <label key={cat} style={{ display: 'inline-block', marginRight: 12 }}><input type="checkbox" checked={form.category_permissions.includes(cat)} onChange={() => toggleCat(cat)} /> {cat}</label>)}</div>
        <label>Pricing rules <textarea rows={2} value={form.pricing_rule} onChange={(e) => setForm({ ...form, pricing_rule: e.target.value })} /></label>
        <label>Internal notes <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        <div className="chInline"><button className="btn-success" disabled={busy || !form.phone || !form.contact_name}>{editing ? 'Save changes' : 'Add Verified Contact'}</button>{editing ? <button type="button" className="miniBtn" onClick={() => { setEditing(false); setForm(blank()); }}>Cancel edit</button> : null}</div>
      </form>
    </div>

    <h2>Verified contacts and recent activity</h2>
    {data.contacts.length === 0 ? <div className="card"><p>No Verified Contacts yet. Use the form above or “Mark as Verified Contact” inside a WhatsApp conversation.</p></div> : null}
    {data.contacts.map((c: any) => {
      const s = c.stats || {};
      const batchList = c.batches || [];
      const failedBatches = batchList.filter((b: any) => b.state === 'failed');
      const panel = open[c.id] || '';
      return <div className="card" key={c.id} style={{ marginTop: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div><h2 style={{ margin: 0 }}>{c.supplier_name || c.contact_name} <span className={c.active && c.authorization_status === 'verified' ? 'ok' : 'bad'}>{c.active && c.authorization_status === 'verified' ? 'AUTHORIZED · ACTIVE' : String(c.authorization_status).toUpperCase() + (c.active ? ' · ACTIVE' : ' · PAUSED')}</span></h2>
            <p>{c.contact_name} · +{c.phone} · conversation #{c.conversation_id || '—'} · customer #{c.customer_id || '—'}</p></div>
          <div className="chInline">
            <button type="button" className="miniBtn" onClick={() => editContact(c)}>Edit</button>
            <button type="button" className="miniBtn" onClick={() => setActive(c, !c.active)}>{c.active ? 'Pause supplier' : 'Enable supplier'}</button>
            <button type="button" className="miniBtn" onClick={() => revoke(c)}>Remove publishing authorization</button>
            <button type="button" className="miniBtn" onClick={() => remove(c)}>Remove</button>
          </div>
        </div>
        <p><small>Connection: {c.conversation_id ? 'linked to WhatsApp conversation #' + c.conversation_id : 'no linked conversation'} · Authorization: {c.authorization_status} · Authorized: {fmt(c.authorized_at)} {c.authorized_by ? 'by ' + c.authorized_by : ''} · Active: {c.active ? 'yes' : 'no'}</small></p>
        <p><small>Review rule: {c.review_mode} · Website permission: {c.auto_website ? 'ON' : 'off'} · Facebook permission: {c.auto_facebook ? 'ON' : 'off'} · Categories: {c.category_permissions.join(', ')}</small></p>
        <p><small>Pricing rule: {c.pricing_rule || '—'} · Last message received: {fmt(c.last_message_at)}</small></p>
        {c.notes ? <p><small>Internal notes: {c.notes}</small></p> : null}
        <div className="chInline" style={{ marginBottom: 8 }}>
          <button type="button" className="miniBtn" onClick={() => flip(c, 'auto_website')}>{c.auto_website ? 'Disable automatic website publishing' : 'Enable automatic website publishing'}</button>
          <button type="button" className="miniBtn" onClick={() => flip(c, 'auto_facebook')}>{c.auto_facebook ? 'Disable automatic Facebook publishing' : 'Enable automatic Facebook publishing'}</button>
        </div>
        <section className="stats">
          <div className="stat"><b>{num(s.total_messages)}</b><span>Total vehicle messages</span></div>
          <div className="stat"><b>{num(s.approved_imports)}</b><span>Successfully imported vehicles</span></div>
          <div className="stat"><b>{num(s.approved_imports)}</b><span>Website posts</span></div>
          <div className="stat"><b>{num(s.facebook_sent)}</b><span>Facebook posts</span></div>
          <div className="stat"><b>{num(s.duplicates)}</b><span>Duplicate advertisements</span></div>
          <div className="stat"><b>{num(s.pending_review)}</b><span>Pending review</span></div>
          <div className="stat"><b>{num(s.failed_jobs) + num(s.facebook_failed)}</b><span>Failed processing jobs</span></div>
        </section>
        <div className="chInline">
          <button type="button" className="miniBtn" onClick={() => setOpen({ ...open, [c.id]: panel === 'messages' ? '' : 'messages' })}>View received messages</button>
          <button type="button" className="miniBtn" onClick={() => setOpen({ ...open, [c.id]: panel === 'imports' ? '' : 'imports' })}>View imported vehicles</button>
          <a className="miniBtn" href="/admin/imports">Review pending vehicles</a>
        </div>
        {failedBatches.length ? <div style={{ marginTop: 8 }}><b>Failed processing jobs</b>{failedBatches.map((b: any) => <div key={b.id} className="chInline"><span>Batch #{b.id} · attempt {b.attempts} · {b.last_error || 'unknown error'}</span><button type="button" className="miniBtn" disabled={busy} onClick={() => retryBatch(b)}>Retry failed job</button></div>)}</div> : null}
        {panel === 'messages' ? <div style={{ marginTop: 10, overflowX: 'auto' }}><h3>Received supplier messages</h3><table><thead><tr><th>Time</th><th>Type</th><th>Text</th><th>State</th><th>Media</th></tr></thead><tbody>{(c.messages || []).map((m: any) => <tr key={m.id}><td>{fmt(m.created_at)}</td><td>{m.message_type}</td><td>{(m.text_body || '').slice(0, 220) || '—'}</td><td>{m.state}</td><td>{m.stored_media_url ? <a href={m.stored_media_url} target="_blank" rel="noreferrer">original</a> : '—'}</td></tr>)}</tbody></table>{!c.messages?.length ? <p>No received messages recorded yet.</p> : null}</div> : null}
        {panel === 'imports' ? <div style={{ marginTop: 10, overflowX: 'auto' }}><h3>Imported vehicles</h3><table><thead><tr><th>Import</th><th>Vehicle</th><th>Review</th><th>Match</th><th>Price</th><th>Stock</th><th>Facebook</th></tr></thead><tbody>{(c.imports || []).map((i: any) => <tr key={i.id}><td><a href="/admin/imports">#{i.id}</a></td><td>{i.brand} {i.model} {i.model_year}</td><td>{i.review_status}</td><td>{i.match_status}</td><td>{i.price_usd ? '$' + i.price_usd : '—'}</td><td>{i.stock_no || (i.approved_vehicle_id ? '#' + i.approved_vehicle_id : '—')}</td><td>{i.facebook_status || '—'} {i.facebook_status === 'failed' ? <button type="button" className="miniBtn" disabled={busy} onClick={() => retryFacebook(i)}>Retry Facebook</button> : null}</td></tr>)}</tbody></table>{!c.imports?.length ? <p>No vehicle imports recorded yet.</p> : null}</div> : null}
        <details style={{ marginTop: 8 }}><summary>Recent activity</summary><ul>{(c.activities || []).slice(0, 16).map((a: any, idx: number) => <li key={idx}>{fmt(a.at)} · {a.kind} · {a.state} · {a.text}</li>)}</ul></details>
      </div>;
    })}
  </>;
}
