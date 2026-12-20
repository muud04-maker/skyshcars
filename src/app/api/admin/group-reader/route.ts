import {adminDenied} from '../../../../lib/admin-guard';
import {deleteGroupSource,groupReaderDashboard,requestManualSync,saveGroupSource,listSupplierSources,saveSupplierSource,deleteSupplierSource,listWhatsAppGroupMembers,listWhatsAppGroupMembershipEvents} from '../../../../lib/group-reader';
import {needsSetupJson} from '../../../../lib/setup';
export const dynamic='force-dynamic';
export async function GET(){
  const d=await adminDenied();if(d)return d;
  try{return Response.json({...await groupReaderDashboard(),supplier_sources:await listSupplierSources(),members:await listWhatsAppGroupMembers(),membership_events:await listWhatsAppGroupMembershipEvents(100)})}catch{return needsSetupJson()}
}
export async function POST(req:Request){
  const d=await adminDenied();if(d)return d;
  const body=await req.json().catch(()=>({}));
  try{
    if(body.action==='request_sync')return Response.json(await requestManualSync(String(body.bridge_id||'primary')));
    if(body.action==='save_supplier')return Response.json(await saveSupplierSource(body));
    return Response.json(await saveGroupSource(body));
  }catch(e:any){return Response.json({error:e?.message||'Could not save group'},{status:400})}
}
export async function DELETE(req:Request){
  const d=await adminDenied();if(d)return d;
  const b=await req.json().catch(()=>({}));
  try{if(b.kind==='supplier')return Response.json(await deleteSupplierSource(Number(b.id)));return Response.json(await deleteGroupSource(Number(b.id)))}catch{return needsSetupJson()}
}
