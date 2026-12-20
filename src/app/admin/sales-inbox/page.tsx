import { redirect } from 'next/navigation';
import { isAdmin } from '../../../lib/admin';
import AdminShell from '../_components/AdminShell';
import SalesInboxClient from './SalesInboxClient';
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (!(await isAdmin())) redirect('/admin/login');
  return <AdminShell><main className="adminPage">
    <div className="adminTitle"><div><h1>Sales WhatsApp Inbox</h1><p>New customer messages and manual follow-ups in the customer&apos;s own language, using the same live WhatsApp conversations and proven reply path as Inbox / Sales Assistant.</p></div><div className="livePill">● SALES</div></div>
    <SalesInboxClient />
  </main></AdminShell>;
}
