'use client';

import { useState } from 'react';

export default function CustomerMarketingTable({ initial }: { initial: any[] }) {
  const [rows, setRows] = useState(initial);

  async function toggle(row: any) {
    const next = !row.marketing_opt_in;
    const response = await fetch('/api/admin/customers/marketing', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: row.id, marketing_opt_in: next }),
    });
    if (response.ok) {
      setRows(rows.map((item) => item.id === row.id ? { ...item, marketing_opt_in: next } : item));
    }
  }

  return <div className="tableWrap">
    <table className="table">
      <thead><tr><th>ID</th><th>Name</th><th>Email</th><th>Account</th><th>Phone</th><th>Country</th><th>What they want</th><th>Sales / follow-up</th><th>Last message</th><th>Language</th><th>WhatsApp updates</th><th>Created</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id}>
        <td>{row.id}</td>
        <td>{row.full_name || '-'}</td>
        <td>{row.email || '-'}</td>
        <td>{row.signup_method
          ? [Number(row.has_password) ? 'Email' : null, Number(row.has_google) ? 'Google' : null].filter(Boolean).join(' + ')
            + (row.last_login_at ? ` · last login ${new Date(row.last_login_at).toLocaleDateString()}` : '')
          : '-'}</td>
        <td>{row.phone || '-'}</td>
        <td>{row.country || '-'}</td>
        <td style={{ maxWidth: 420 }}>{row.wants || 'Not identified yet'}</td>
        <td>{row.sales_status || 'new'} / {row.follow_up_status || 'none'}{row.follow_up_at ? ` · ${new Date(String(row.follow_up_at).replace(' ', 'T')).toLocaleString()}` : ''}</td>
        <td style={{ maxWidth: 320 }}>{row.last_message ? <><span>{String(row.last_message).slice(0, 140)}</span><br /><small className="muted">{row.last_contact ? new Date(String(row.last_contact).replace(' ', 'T')).toLocaleString() : ''}</small></> : '-'}</td>
        <td>{row.preferred_language || '-'}</td>
        <td><button type="button" className="btn" onClick={() => void toggle(row)}>{row.marketing_opt_in ? 'OPTED IN' : 'NO OPT-IN'}</button></td>
        <td>{new Date(row.created_at).toLocaleString()}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
