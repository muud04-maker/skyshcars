import {tick} from '../../../../lib/suite-monitor';
import {after} from 'next/server';
import {dailyWorkScan,dispatchScheduledWork,supervisorSafetyCheck} from '../../../../lib/agent-control';
import {runDueCampaigns} from '../../../../lib/automation';

import {reconcilePendingFacebookPublications} from '../../../../lib/social';
import {processAutomaticSupervision} from '../../../../lib/automatic-supervision';

import {processDueVerifiedContactBatches} from '../../../../lib/verified-contacts';
export const dynamic='force-dynamic';
// Campaigns + Part 6: return the AI to chats whose staff pause has just expired.
export async function GET(req:Request){
  const secret=process.env.AUTOMATION_CRON_SECRET||process.env.WHATSAPP_SERVICE_SECRET||'';
  const given=req.headers.get('authorization')?.replace(/^Bearer\s+/i,'')||new URL(req.url).searchParams.get('secret')||'';
  if(!secret||given!==secret)return Response.json({error:'Unauthorized'},{status:401});
  // No timer-based AI auto-resume any more: the AI only answers after a NEW customer message.
  // The dedicated reply cron owns customer retries and the watchdog.
  const [results,publicationReconciliation,workScan,automaticSupervision,verifiedContacts]=await Promise.all([
    runDueCampaigns(),reconcilePendingFacebookPublications().catch(()=>[]),
    dailyWorkScan().catch(()=>({error:'Work Agent scan unavailable'})),
    processAutomaticSupervision({workLimit:3,supervisorLimit:2}).catch(e=>({error:String(e?.message||'Automatic supervision unavailable')})),
    processDueVerifiedContactBatches(5).catch(e=>({error:String(e?.message||'Verified Contacts worker unavailable')})),
  ]);
  const supervision=await supervisorSafetyCheck('scheduled-supervisor').catch(()=>({error:'Supervisor review unavailable'}));
  const workDispatch='error' in supervision?{skipped:'Supervisor unavailable'}:await dispatchScheduledWork().catch(()=>({error:'Work Agent dispatch unavailable'}));
  after(async()=>{await tick('automation').catch(()=>console.error('SUITE_MONITOR_FAILED'))});
  return Response.json({ok:true,results,publicationReconciliation,verifiedContacts,workScan,automaticSupervision,supervision,workDispatch});
}
