import { redirect } from 'next/navigation';
import { getAdminSession } from '../../../../lib/admin';
import AdminShell from '../../_components/AdminShell';
import HumanAgentDashboard from './HumanAgentDashboard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Human Agent Workspace', robots: { index: false, follow: false } };

export default async function Page() {
  const admin = await getAdminSession();
  if (!admin) redirect('/admin/login');
  if (admin.role === 'staff') redirect('/admin');
  return <AdminShell><HumanAgentDashboard/></AdminShell>;
}
