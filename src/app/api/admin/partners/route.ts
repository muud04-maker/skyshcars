import { NextResponse } from 'next/server';
import { adminDenied } from '../../../../lib/admin-guard';
import { getAdminSession } from '../../../../lib/admin';
import { deactivatePartner, partnerList, savePartner } from '../../../../lib/partners';

export const dynamic='force-dynamic';

export async function GET(request:Request){
  const denied=await adminDenied();if(denied)return denied;
  try{return NextResponse.json({partners:await partnerList(new URL(request.url).searchParams.get('q')||'')},{headers:{'Cache-Control':'no-store'}})}
  catch{return NextResponse.json({error:'Could not load partners'},{status:500})}
}
export async function POST(request:Request){
  const denied=await adminDenied();if(denied)return denied;
  const actor=(await getAdminSession())?.email||'admin';
  const body=await request.json().catch(()=>null);
  if(!body||typeof body!=='object')return NextResponse.json({error:'Invalid request'},{status:400});
  try{return NextResponse.json(await savePartner(body,actor))}
  catch(e:any){return NextResponse.json({error:String(e?.message||'Could not save partner').slice(0,200)},{status:400})}
}
export async function DELETE(request:Request){
  const denied=await adminDenied();if(denied)return denied;
  const actor=(await getAdminSession())?.email||'admin';
  const body=await request.json().catch(()=>({}));
  if(!Number(body?.id))return NextResponse.json({error:'Partner id required'},{status:400});
  return NextResponse.json(await deactivatePartner(Number(body.id),actor));
}
