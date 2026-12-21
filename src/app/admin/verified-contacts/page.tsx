import { redirect } from 'next/navigation';
import { isAdmin } from '../../../lib/admin';
import AdminShell from '../_components/AdminShell';
import VerifiedContactsClient from './VerifiedContactsClient';

export const dynamic = 'force-dynamic';

export default async function Page() {
  if (!(await isAdmin())) redirect('/admin/login');
  return <AdminShell><main className="adminPage">
    <div className="adminTitle"><div><h1>Verified Contacts</h1>
      <p>Authorize existing WhatsApp contacts by phone number. Authorized supplier advertisements enter the Work Agent import pipeline; ordinary customers stay on the Sales AI.</p>
    </div></div>
    <VerifiedContactsClient />
  </main></AdminShell>;
}
