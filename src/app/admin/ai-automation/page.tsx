import { redirect } from 'next/navigation';
import { isAdmin } from '../../../lib/admin';
import AdminShell from '../_components/AdminShell';
import AiAutomationClient from './AiAutomationClient';
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (!(await isAdmin())) redirect('/admin/login');
  return <AdminShell><main className="adminPage">
    <div className="adminTitle"><div><h1>AI Automation</h1><p>Telegram and WhatsApp vehicle imports, automatic website/Facebook publication, queue controls, supervisor and integration health.</p></div></div>
    <AiAutomationClient />
  </main></AdminShell>;
}
