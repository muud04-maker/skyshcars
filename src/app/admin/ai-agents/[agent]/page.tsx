// Individual Sales, Work and Supervisor AI workspaces.
import { redirect, notFound } from 'next/navigation';
import { getAdminSession } from '../../../../lib/admin';
import { isAgent } from '../../../../lib/agent-control-rules';
import AdminShell from '../../_components/AdminShell';
import AgentDashboard from '../AgentDashboard';
export const dynamic='force-dynamic';
export const metadata={title:'AI Agent Workspace',robots:{index:false,follow:false}};
export default async function Page({params}:{params:Promise<{agent:string}>}){
  const admin=await getAdminSession();
  if(!admin) redirect('/admin/login');
  if(admin.role==='staff') redirect('/admin');
  const {agent}=await params;
  if(!isAgent(agent)) notFound();
  return <AdminShell><AgentDashboard view={agent}/></AdminShell>;
}
