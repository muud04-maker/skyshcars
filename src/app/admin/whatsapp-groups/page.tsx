import { redirect } from 'next/navigation';
import { isAdmin } from '../../../lib/admin';
import AdminShell from '../_components/AdminShell';
import WhatsAppGroupsClient from './WhatsAppGroupsClient';
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (!(await isAdmin())) redirect('/admin/login');
  return <AdminShell><main className="adminPage">
    <div className="adminTitle"><div><h1>WhatsApp Groups</h1><p>Verified group membership from the linked local WhatsApp bridge. Unknown is never shown as not-a-member.</p></div></div>
    <WhatsAppGroupsClient />
  </main></AdminShell>;
}
