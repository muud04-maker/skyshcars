import { redirect } from 'next/navigation';
import { isAdmin } from '../../../lib/admin';
import AdminShell from '../_components/AdminShell';
import PartnersClient from './PartnersClient';

export const dynamic='force-dynamic';
export const metadata={title:'Partners & Country Contacts',robots:{index:false,follow:false}};

export default async function Page(){
  if(!(await isAdmin()))redirect('/admin/login');
  return <AdminShell><main className="adminPage">
    <div className="adminTitle"><div><h1>Partners &amp; Country Contacts</h1><p>Verified supplier, shipping and local-agent information available to the sales AI. Private notes never reach customers.</p></div></div>
    <PartnersClient/>
  </main></AdminShell>;
}
