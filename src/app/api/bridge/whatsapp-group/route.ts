import {createGroupImport} from '../../../../lib/group-import';
import {bridgeAuthorized,isGroupAllowed,touchGroup,isSupplierContactAllowed,touchSupplierContact} from '../../../../lib/group-reader';
import {getAutomationSettings} from '../../../../lib/automation';
import {isAutomationPaused} from '../../../../lib/automation-pause';
import {autoPublishWhatsAppImport} from '../../../../lib/whatsapp-auto-publish';
import {createHash} from 'node:crypto';
import {one} from '../../../../lib/db';
export const dynamic='force-dynamic';
export async function POST(req:Request){
  let b:any=null;
  if(!bridgeAuthorized(req))return Response.json({error:'Unauthorized'},{status:401});
  try{
    const settings=await getAutomationSettings();
    if(!settings.group_reader_enabled)return Response.json({error:'Group Reader imports are disabled in Automation Center'},{status:423});
    if(await isAutomationPaused())return Response.json({error:'AI automation is paused in Sky Cars Admin'},{status:423});
    b=await req.json();const name=String(b.groupName||'');const gid=String(b.groupId||'');
    const allowedGroup=await isGroupAllowed(name,gid);
    const allowedContact=!allowedGroup&&await isSupplierContactAllowed(name,gid);
    if(!allowedGroup&&!allowedContact)return Response.json({error:'Source is not authorized in Sky Cars Admin'},{status:403});
    const out=await createGroupImport(b);
    if(allowedGroup)await touchGroup(name,String(b.messageId||''),gid); else await touchSupplierContact(gid,String(b.messageId||''));
    let auto:any=null;
    if(out?.created&&out?.listing){try{auto=await autoPublishWhatsAppImport(Number(out.id));}catch(e:any){console.error('WHATSAPP_AUTO_PUBLISH',e?.message||e);}}
    return Response.json({ok:true,...out,auto});
  }catch(e:any){
    console.error('GROUP_BRIDGE',e);
    try{
      const raw=String(b?.messageId||'').trim();
      const sid=raw.length<=190?raw:'grp-'+createHash('sha256').update(raw).digest('hex').slice(0,48);
      const saved:any=sid?await one<any>(`SELECT id,review_status FROM inventory_import_items WHERE source='whatsapp_group' AND source_message_id=? LIMIT 1`,[sid]):null;
      if(saved){
        let auto:any=null; if(saved.review_status==='pending'){try{auto=await autoPublishWhatsAppImport(Number(saved.id));}catch(ae:any){console.error('WHATSAPP_AUTO_PUBLISH_RECOVERY',ae?.message||ae);}}
        return Response.json({ok:true,recovered:true,id:Number(saved.id),status:saved.review_status,auto,detail:String(e?.message||e).slice(0,300)});
      }
    }catch(re:any){console.error('GROUP_BRIDGE_RECOVERY',re?.message||re);}
    return Response.json({error:'Import failed temporarily; the bridge will retry.',detail:String(e?.message||e).slice(0,500)},{status:503});
  }
}
