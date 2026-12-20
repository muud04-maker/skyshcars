'use client';
import { useEffect, useMemo, useState } from 'react';
function dt(v: any) { return v ? new Date(String(v).replace(' ', 'T')).toLocaleString() : 'Never'; }
export default function WhatsAppGroupsClient() {
  const [d, setD] = useState<any>(null); const [msg, setMsg] = useState(''); const [q, setQ] = useState('');
  async function load() { const r = await fetch('/api/admin/group-reader', { cache: 'no-store' }); const j = await r.json().catch(() => ({})); if (!r.ok) { setMsg(j.error || 'Could not load groups'); return; } setD(j); }
  useEffect(() => { void load(); }, []);
  const members = useMemo(() => { const a = d?.members || []; const n = q.trim().toLowerCase(); return n ? a.filter((m: any) => String(m.display_name || m.customer_name || '').toLowerCase().includes(n) || String(m.phone || '').includes(n)) : a; }, [d, q]);
  if (!d) return <p>{msg || 'Loading WhatsApp group data…'}</p>;
  const b = d.bridges?.[0] || {}; const grp = (d.groups || [])[0] || {}; const mm = d.members || [];
  const role: any = {}; let matched = 0; for (const m of mm) { role[m.member_role || 'member'] = (role[m.member_role || 'member'] || 0) + 1; if (m.customer_id) matched++; }
  return <>
    <section className="stats">
      <div className="stat"><b>{b.status || 'never'}</b><span>Bridge state · heartbeat {dt(b.last_heartbeat_at)}</span></div>
      <div className="stat"><b>{b.visible_groups ?? '—'}</b><span>Visible WhatsApp groups</span></div>
      <div className="stat"><b>{grp.group_name || '—'}</b><span>Authorized import group</span></div>
      <div className="stat"><b>{mm.length}</b><span>Verified participants</span></div>
      <div className="stat"><b>{matched}</b><span>Matched to Sky Cars customers</span></div>
      <div className="stat"><b>{dt(grp.last_seen_at)}</b><span>Last membership verification</span></div>
    </section>
    <p className="muted">Roles: {Object.entries(role).map(([k, v]: any) => k + ' ' + v).join(' · ')}. Group ID {grp.group_external_id || '—'}; import enabled: {grp.enabled ? 'yes' : 'no'} (controls on the Group Reader page). Member data is admin-only. If the bridge is offline, last verified snapshot only — not proof of current membership.</p>
    <section className="card">
      <h2>Participants — {grp.group_name || 'authorized group'}</h2>
      <p className="muted">WhatsApp did not return display names for these participant objects; names shown come from matching Sky Cars customer records. Numbers come from the verified participant IDs.</p>
      <label>Search name or number<input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" /></label>
      <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>Name (customer record)</th><th>Phone</th><th>Role</th><th>Customer</th><th>Last verified</th></tr></thead>
      <tbody>{members.map((m: any) => <tr key={m.id}><td>{m.customer_name || m.display_name || '—'}</td><td>{m.phone || '—'}</td><td>{m.member_role}</td><td>{m.customer_id ? <a href={'/admin/customers?search=' + encodeURIComponent(m.phone || '')}>customer #{m.customer_id}</a> : 'no confirmed customer record'}</td><td>{dt(m.last_seen_at)}</td></tr>)}
      {!members.length && <tr><td colSpan={5}>No verified member snapshot yet. Unknown — not “not a member”.</td></tr>}</tbody></table></div>
    </section>
    <section className="card">
      <h2>Recent membership changes (verified snapshots)</h2>
      <div className="agentTableWrap"><table className="agentTable"><thead><tr><th>When</th><th>Participant</th><th>Change</th><th>Detail</th></tr></thead>
      <tbody>{(d.membership_events || []).slice(0, 40).map((e: any) => <tr key={e.id}><td>{dt(e.created_at)}</td><td>{e.display_name || e.participant_id}</td><td>{e.change_type}</td><td>{e.details}</td></tr>)}
      {!(d.membership_events || []).length && <tr><td colSpan={4}>No membership changes recorded yet.</td></tr>}</tbody></table></div>
    </section>
  </>;
}
