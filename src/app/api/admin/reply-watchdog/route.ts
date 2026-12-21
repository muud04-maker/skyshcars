import { getAdminSession } from '../../../../lib/admin';
import { processReplyWatchdog } from '../../../../lib/reply-watchdog';
import { processDueAiReplies } from '../../../../lib/ai-queue-worker';
export const dynamic='force-dynamic';
export const runtime='nodejs';
async function allowed(){ const s=await getAdminSession(); return s?.role==='owner'||s?.role==='admin'; }
export async function POST(req:Request){
  if(!await allowed()) return Response.json({error:'Owner or administrator access required'},{status:403});
  try{ const b:any=await req.json().catch(()=>({})); const wd=await processReplyWatchdog({limit:Number(b.limit||12),minAgeMinutes:Number(b.minAgeMinutes??5),maxAgeHours:Number(b.maxAgeHours??72),maxAttempts:Number(b.maxAttempts??3),dryRun:!!b.dryRun,resetEscalated:!!b.resetEscalated});
    let processed:any=null; if(b.runNow&&!b.dryRun){ await new Promise(r=>setTimeout(r,2500)); processed=await processDueAiReplies(Math.max(1,Math.min(25,Number(b.runLimit||12)))).catch(e=>[{error:String(e?.message||e)}]); }
    return Response.json({ok:true,watchdog:wd,processed}); }catch(e:any){ return Response.json({ok:false,error:String(e?.message||e)},{status:500}); }
}
