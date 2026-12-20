import { redirect } from 'next/navigation';
import { isAdmin } from '../../../lib/admin';
import AdminShell from '../_components/AdminShell';
import IntegrationsClient from './IntegrationsClient';
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (!(await isAdmin())) redirect('/admin/login');
  return <AdminShell><main className="adminPage">
    <div className="adminTitle"><div><h1>Integrations &amp; Credentials</h1><p>Connection status, last verification, failures and known token expiry. Secret values are never displayed.</p></div></div>
    <IntegrationsClient />
  </main></AdminShell>;
}
