import { redirect } from 'next/navigation';
import { isAdmin } from '../../../lib/admin';
import AdminShell from '../_components/AdminShell';
import VisitorsClient from './VisitorsClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Website Visitors', robots: { index: false, follow: false, noarchive: true } };

export default async function Page() {
  if (!(await isAdmin())) redirect('/admin/login');
  return <AdminShell><main className="adminPage">
    <div className="adminTitle">
      <div>
        <h1>Website Visitors</h1>
        <p>See anonymous visitors, their country and the vehicle or shipping interest shown by the pages they open.</p>
      </div>
      <a className="miniBtn" href="/admin/customer-history">Customer History</a>
    </div>
    <VisitorsClient />
  </main></AdminShell>;
}
