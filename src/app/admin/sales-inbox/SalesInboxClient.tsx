'use client';
import { useEffect, useMemo, useState } from 'react';

type Row = any;
function waitingLabel(m: any) { const n = Number(m); if (!Number.isFinite(n)) return '—'; if (n < 60) return n + ' min'; if (n < 1440) return Math.round(n / 60) + ' h'; return Math.round(n / 1440) + ' d'; }
function date(v: any) { return v ? new Date(String(v).replace(' ', 'T')).toLocaleString() : '—'; }
function langName(code: any) { const m: any = { en: 'English', fr: 'Français', ar: 'العربية', so: 'Soomaali', sw: 'Kiswahili', zh: '中文', pt: 'Português', es: 'Español' }; return m[String(code || '').toLowerCase()] || String(code || 'unknown'); }

export default function SalesInboxClient() {
  const [tab, setTab] = useState<'new' | 'followup'>('new');
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [selId, setSelId] = useState<number | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [draft, setDraft] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [newSort, setNewSort] = useState('newest');
  const [followSort, setFollowSort] = useState('longest');
  const [exclusions, setExclusions] = useState<Row[]>([]);
  const [prepared, setPrepared] = useState<Row[]>([]);

  async function load() { try { const [r, er, pr] = await Promise.all([fetch('/api/admin/conversations/inbox?limit=300', { cache: 'no-store' }), fetch('/api/admin/sales-inbox/exclusions', { cache: 'no-store' }), fetch('/api/admin/sales-inbox/followup-draft', { cache: 'no-store' })]); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not load conversations'); setRows(j.conversations || []); if (er.ok) { const ej = await er.json(); setExclusions(ej.exclusions || []); } if (pr.ok) { const pj = await pr.json(); setPrepared(pj.drafts || []); } } catch (e: any) { setMsg(String(e?.message || e)); } }
  useEffect(() => {
    void load();
    const u = new URLSearchParams(window.location.search);
    if (u.get('tab') === 'followup') setTab('followup');
    const cid = Number(u.get('conversation'));
    if (cid) { setTab('followup'); void pick(cid); }
  }, []);

  async function pick(id: number) {
    setSelId(id); setDetail(null); setDraft(''); setNotice(''); setMsg('');
    try { const r = await fetch('/api/admin/conversations/' + id, { cache: 'no-store' }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not load conversation'); setDetail(j); } catch (e: any) { setMsg(String(e?.message || e)); }
  }

  const excludedIds = useMemo(() => new Set((exclusions || []).map((e: any) => Number(e.conversation_id))), [exclusions]);
  const waitingAll = useMemo(() => rows.filter((c) => Number(c.needs_reply) === 1), [rows]);
  const waiting = useMemo(() => waitingAll.filter((c) => !excludedIds.has(Number(c.id))), [waitingAll, excludedIds]);
  const followup = useMemo(() => waiting.filter((c) => Number(c.waiting_minutes || 0) >= 10080), [waiting]);
  const qs = q.trim().toLowerCase();
  const searchMatch = (c: any) => !qs || String(c.full_name || '').toLowerCase().includes(qs) || String(c.phone || '').includes(qs) || String(c.preview || '').toLowerCase().includes(qs);
  const newFiltered = useMemo(() => {
    const base = rows.filter((c) => Number(c.needs_reply) === 1 || String(c.last_message_at || '') > new Date(Date.now() - 86400000).toISOString()).filter(searchMatch);
    return base.slice().sort((a, b) => {
      if (newSort === 'oldest') return String(a.last_message_at).localeCompare(String(b.last_message_at));
      if (newSort === 'priority') return Number(b.priority_score || 0) - Number(a.priority_score || 0) || String(b.last_message_at).localeCompare(String(a.last_message_at));
      return String(b.last_message_at).localeCompare(String(a.last_message_at));
    });
  }, [rows, q, newSort]);
  const followFiltered = useMemo(() => {
    return followup.filter(searchMatch).slice().sort((a, b) => {
      if (followSort === 'priority') return Number(b.priority_score || 0) - Number(a.priority_score || 0) || Number(b.waiting_minutes || 0) - Number(a.waiting_minutes || 0);
      if (followSort === 'newest') return String(b.last_message_at).localeCompare(String(a.last_message_at));
      if (followSort === 'oldest') return String(a.last_message_at).localeCompare(String(b.last_message_at));
      return Number(b.waiting_minutes || 0) - Number(a.waiting_minutes || 0);
    });
  }, [followup, q, followSort]);
  async function excludeFromFollowup(c: any) {
    if (!window.confirm('Remove ' + (c.full_name || c.phone || 'this customer') + ' from WhatsApp follow-ups?')) return;
    try { const r = await fetch('/api/admin/sales-inbox/exclusions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'exclude', conversation_id: c.id, reason: 'Removed from the follow-up list by administrator' }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not remove from follow-up'); if (selId === c.id) { setSelId(null); setDetail(null); } await load(); setNotice('Removed from follow-up list.'); } catch (e: any) { setMsg(String(e?.message || e)); }
  }
  async function restoreExcluded(id: number) {
    try { const r = await fetch('/api/admin/sales-inbox/exclusions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'restore', conversation_id: id }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not restore follow-up'); await load(); setNotice('Follow-up restored.'); } catch (e: any) { setMsg(String(e?.message || e)); }
  }
  const sel = rows.find((c) => c.id === selId) || prepared.find((c: any) => Number(c.conversation_id) === Number(selId)) || null;
  useEffect(() => { if (!selId || draft) return; const p: any = prepared.find((x: any) => Number(x.conversation_id) === Number(selId)); if (p?.draft) setDraft(String(p.draft)); }, [prepared, selId]);
  const msgs = detail?.messages || [];
  const slots = sel?.slots || {};
  const today = rows.filter((c) => String(c.last_message_at || '') > new Date(Date.now() - 86400000).toISOString()).length;
  const aiActive = rows.filter((c) => String(c.mode) === 'ai' || String(c.mode) === 'both').length;
  const staffFlagged = rows.filter((c) => Number(c.needs_staff) === 1).length;

  async function makeDraft() {
    if (!selId) return; setDrafting(true); setMsg(''); setNotice('');
    try { const r = await fetch('/api/admin/sales-inbox/followup-draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversation_id: selId }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not draft follow-up'); setDraft(String(j.draft || '')); } catch (e: any) { setMsg(String(e?.message || e)); } finally { setDrafting(false); }
  }
  async function sendFollowup() {
    if (!selId || !draft.trim()) { setMsg('Write or draft a follow-up message first.'); return; }
    if (!window.confirm('Send this WhatsApp follow-up to ' + (sel?.full_name || sel?.phone || 'this customer') + '?')) return;
    setSending(true); setMsg(''); setNotice('');
    try { const r = await fetch('/api/admin/conversations/' + selId + '/reply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: draft }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not send follow-up'); setNotice('Follow-up sent through the WhatsApp reply path.'); setDraft(''); await fetch('/api/admin/sales-inbox/followup-draft', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversation_id: selId }) }).catch(() => null); await pick(selId); await load(); setNotice('Follow-up sent through the WhatsApp reply path.'); } catch (e: any) { setMsg(String(e?.message || e)); } finally { setSending(false); }
  }

  return <>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
      <button className={'btn' + (tab === 'new' ? '' : ' secondary')} onClick={() => setTab('new')}>New messages ({waiting.length})</button>
      <button className={'btn' + (tab === 'followup' ? '' : ' secondary')} onClick={() => setTab('followup')}>WhatsApp follow-up desk ({followup.length})</button>
      <button className="miniBtn" onClick={() => void load()}>Refresh</button>
    </div>
    {msg && <p style={{ color: '#a00' }}>{msg}</p>}
    {notice && <p style={{ color: '#0b7a3b' }}>{notice}</p>}

    {tab === 'new' && <>
      <section className="stats">
        <div className="stat"><b>{today}</b><span>Active in last 24 h</span></div>
        <div className="stat"><b>{waiting.length}</b><span>Waiting for a reply</span></div>
        <div className="stat"><b>{aiActive}</b><span>AI / BOTH conversations</span></div>
        <div className="stat"><b>{staffFlagged}</b><span>Needs staff</span></div>
      </section>
      <section className="card">
        <h2>New sales messages</h2>
        <p className="muted">New and waiting customer messages from the same live WhatsApp data. Language, budget, destination and current vehicle are included so Sales AI and you use the full customer context.</p>
        <label>Search name, phone or message<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search new messages" /></label>
        <label>Sort by <select value={newSort} onChange={(e) => setNewSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="priority">High purchase priority</option></select></label>
        <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Customer</th><th>Country / language</th><th>Mode</th><th>Waiting</th><th>Last message</th><th>Next step</th></tr></thead>
        <tbody>{newFiltered.map((c) => <tr key={c.id}><td><b>{c.full_name || c.phone || ('Conversation #' + c.id)}</b><br /><small>{c.phone || '—'} · {c.priority_label || '—'}</small></td><td>{c.country || 'unknown'}<br /><small>{langName(c.slots?.detected_language)}</small></td><td>{String(c.mode || '').toUpperCase()}</td><td>{waitingLabel(c.waiting_minutes)}</td><td>{String(c.preview || '').replace(/\n/g, ' ').slice(0, 220)}</td><td style={{ whiteSpace: 'nowrap' }}><a className="miniBtn" href={'/admin/whatsapp?focus=' + c.id}>Open chat</a> <button className="miniBtn" onClick={() => { setTab('followup'); void pick(c.id); }}>Follow up</button></td></tr>)}
        {!newFiltered.length && <tr><td colSpan={6}>No new sales messages match this view.</td></tr>}</tbody></table></div>
      </section>
    </>}

    {tab === 'followup' && <>
      <p className="muted">Use this place to send follow-up messages. It reads the full stored customer record and conversation, drafts in the customer&apos;s own language, then sends through the same WhatsApp reply path as the existing inbox.</p>
      <section className="card" style={{ marginBottom: 12 }}>
        <h2>Prepared follow-up list — messages ready to send ({prepared.length})</h2>
        <p className="muted">These drafts are saved and already written in the customer&apos;s language. Click a customer to review the draft, then send or edit it.</p>
        {prepared.map((p: any) => <div key={p.conversation_id} onClick={() => void pick(Number(p.conversation_id))} style={{ cursor: 'pointer', padding: '6px 0', borderBottom: '1px solid #eee' }}>
          <b>{p.full_name || p.phone || ('Conversation #' + p.conversation_id)}</b> <small>{p.country || 'unknown'} · {langName(p.language)} · {p.phone || ''}</small>
          <br /><small>{String(p.draft || '').replace(/\n/g, ' ').slice(0, 260)}</small>
        </div>)}
        {!prepared.length && <p>No prepared drafts yet. Use the draft button below to save one.</p>}
      </section>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 1fr) minmax(420px, 2fr)', gap: 12, alignItems: 'start' }}>
        <section className="card" style={{ maxHeight: '78vh', overflow: 'auto' }}>
          <h2>Waiting / follow-up candidates</h2>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer" />
          <label>Sort by <select value={followSort} onChange={(e) => setFollowSort(e.target.value)}><option value="longest">Longest waiting first</option><option value="newest">Most recent contact first</option><option value="oldest">Oldest contact first</option><option value="priority">High purchase priority (serious first)</option></select></label>
          <p className="muted">{followup.length} customer(s) eligible after 7 full days of inactivity · {exclusions.length} removed from follow-up</p>
          {followFiltered.map((c) => <div key={c.id} onClick={() => void pick(c.id)} style={{ cursor: 'pointer', padding: '8px 6px', borderLeft: c.id === selId ? '4px solid #e9a400' : '3px solid transparent', background: c.id === selId ? '#fff6de' : 'transparent' }}>
            <b>{c.full_name || c.phone}</b><br /><small>{c.country || 'unknown'} · {langName(c.slots?.detected_language)} · {String(c.mode).toUpperCase()} · {waitingLabel(c.waiting_minutes)}</small><br />
            <small>{String(c.preview || '').replace(/\n/g, ' ').slice(0, 120)}</small><br /><button className="miniBtn" onClick={(e) => { e.stopPropagation(); void excludeFromFollowup(c); }}>Remove from follow-up</button>
          </div>)}
          {!followFiltered.length && <p>No follow-up candidates after 7 full days of inactivity (or all are hidden by search/removal).</p>}
        </section>
        <section className="card">
          {!sel && <p>Select a customer from the list to see their full information and send a follow-up.</p>}
          {sel && <>
            <h2>{sel.full_name || sel.phone} · full customer information</h2>
            <p className="muted">Phone {sel.phone || '—'} · {sel.country || 'country unknown'} · Language: {langName(slots.detected_language)} ({slots.detected_language || 'unknown'}) · Mode {String(sel.mode).toUpperCase()} · Priority {sel.priority_score || '—'} ({sel.priority_label || '—'})</p>
            <p><b>Saved information:</b> {Object.keys(slots).length ? JSON.stringify(slots) : 'No structured slots saved yet — the full conversation below is the context.'}</p>
            <p><b>Current vehicle:</b> {sel.current_stock_no ? ('stock ' + sel.current_stock_no) : 'none set'} · <b>Needs staff:</b> {sel.needs_staff ? (sel.needs_staff_reason || 'yes') : 'no'}</p>
            <label>Follow-up message (customer language — edit before sending)<textarea rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={'Write the follow-up in ' + langName(slots.detected_language) + '...'} style={{ width: '100%' }} /></label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
              <button className="miniBtn" disabled={drafting} onClick={() => void makeDraft()}>{drafting ? 'Drafting...' : 'Draft follow-up in customer language'}</button>
              <button className="btn" disabled={sending || !draft.trim()} onClick={() => void sendFollowup()}>{sending ? 'Sending...' : 'Send WhatsApp follow-up'}</button>
            </div>
            <details><summary>Full recent conversation ({msgs.length} loaded)</summary>
              <div style={{ maxHeight: 320, overflow: 'auto', marginTop: 8 }}>{msgs.slice(-30).map((m: any) => <p key={m.id}><b>{m.sender}</b> · {date(m.created_at)}<br />{String(m.body || '').replace(/\n/g, ' ').slice(0, 500)}</p>)}</div>
            </details>
          </>}
        </section>
      </div>
      <section className="card" style={{ marginTop: 12 }}>
        <h2>Excluded from follow-up ({exclusions.length})</h2>
        <p className="muted">These customers are removed from the follow-up candidate list and from Work Agent automatic follow-up eligibility. Click restore to put them back.</p>
        {exclusions.length ? exclusions.map((e: any) => <div key={e.conversation_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0' }}><span>{e.full_name || e.phone || ('Conversation #' + e.conversation_id)} <small>{e.reason || ''}</small></span><button className="miniBtn" onClick={() => void restoreExcluded(Number(e.conversation_id))}>Restore follow-up</button></div>) : <p>No excluded customers.</p>}
      </section>
    </>}
  </>;
}
