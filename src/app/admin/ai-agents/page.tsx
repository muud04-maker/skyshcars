// Legacy control-center URL: Supervisor AI is the highest workspace, not an overview page.
import { redirect } from 'next/navigation';
import { getAdminSession } from '../../../lib/admin';
export const dynamic='force-dynamic';
export const metadata={title:'AI Agents',robots:{index:false,follow:false}};
export default async function Page(){
  const admin=await getAdminSession();
  if(!admin) redirect('/admin/login');
  if(admin.role==='staff') redirect('/admin');
  redirect('/admin/ai-agents/supervisor');
}
