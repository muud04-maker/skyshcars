import { redirect } from 'next/navigation';
import { isAdmin } from '../../../lib/admin';
import { rows } from '../../../lib/db';
import { ensureAutomationSchema } from '../../../lib/automation';
import { ensureCustomerAuthSchema } from '../../../lib/customer-auth';
import { ensureCustomerFactsSchema } from '../../../lib/customer-facts';
import { ensureCustomerContextSchema } from '../../../lib/customer-context';
import AdminShell from '../_components/AdminShell';
import NeedsSetup from '../_components/NeedsSetup';
import CustomerMarketingTable from './CustomerMarketingTable';

export const dynamic = 'force-dynamic';

export default async function Page() {
  if (!(await isAdmin())) redirect('/admin/login');
  const customers = await (async () => {
    await ensureAutomationSchema();
    await ensureCustomerAuthSchema();
    await ensureCustomerFactsSchema();
    await ensureCustomerContextSchema();
    return rows<any>(`SELECT c.id,c.full_name,c.phone,COALESCE(c.email,a.email) AS email,c.country,
      c.preferred_language,c.marketing_opt_in,c.marketing_opt_in_at,c.marketing_opt_out_at,c.created_at,
      a.signup_method,a.password_hash IS NOT NULL AS has_password,a.google_sub IS NOT NULL AS has_google,a.last_login_at,
      c.assigned_staff,c.sales_status,c.follow_up_status,c.follow_up_at,
      (SELECT MAX(m.created_at) FROM messages m JOIN conversations cv ON cv.id=m.conversation_id WHERE cv.customer_id=c.id) last_contact,
      (SELECT m.body FROM messages m JOIN conversations cv ON cv.id=m.conversation_id WHERE cv.customer_id=c.id ORDER BY m.id DESC LIMIT 1) last_message,
      (SELECT GROUP_CONCAT(CONCAT(REPLACE(f.fact_key,'_',' '),': ',f.fact_value)
        ORDER BY f.fact_key SEPARATOR ' | ')
        FROM customer_facts f WHERE f.customer_id=c.id AND f.active=1
        AND f.fact_key IN ('preferred_category','preferred_brand','preferred_model','budget_max',
          'destination_country','destination_port','purchase_intent')) AS wants
      FROM customers c
      LEFT JOIN customer_accounts a ON a.customer_id=c.id
      ORDER BY c.created_at DESC LIMIT 500`);
  })().catch(() => null);

  if (!customers) {
    return <AdminShell><main className="adminPage">
      <div className="adminTitle"><div><h1>Customers</h1></div></div>
      <NeedsSetup what="Customers" />
    </main></AdminShell>;
  }

  return <AdminShell><main className="adminPage">
    <div className="adminTitle">
      <div><h1>Customers</h1><p>Every customer, country, buying intent and explicit WhatsApp marketing permission.</p></div>
      <a className="miniBtn" href="/admin/customer-history">Conversation history</a>
    </div>
    {customers.length
      ? <CustomerMarketingTable initial={customers} />
      : <div className="card"><p className="muted">No customer records yet.</p></div>}
  </main></AdminShell>;
}
