// AI Agent Control Center overview.
import { redirect } from 'next/navigation';
import { getAdminSession } from '../../../lib/admin';
import AdminShell from '../_components/AdminShell';
import AgentDashboard from './AgentDashboard';
export const dynamic='force-dynamic';
export const metadata={title:'AI Agent Control Center',robots:{index:false,follow:false}};
export default async function Page(){
  const admin=await getAdminSession();
  if(!admin) redirect('/admin/login');
  if(admin.role==='staff') redirect('/admin');
  return <AdminShell><AgentDashboard view="overview"/></AdminShell>;
}
