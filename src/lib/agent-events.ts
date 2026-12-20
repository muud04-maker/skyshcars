import { db, rows } from './db';
import { classifyAgentEvent } from './automatic-supervision-rules';

let ready: Promise<void> | null = null;
function redactDiagnostic(value: string) {
  return value
    .replace(/\bEAA[A-Za-z0-9_-]{20,}\b/g, '[meta-token removed]')
    .replace(/([?&](?:access_token|token)=)[^&\s"']+/gi, '$1[removed]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]{20,}/gi, '$1 [removed]');
}
export function ensureAgentEvents(){
  if(!ready) ready=db().execute(`CREATE TABLE IF NOT EXISTS ai_agent_events(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    conversation_id BIGINT UNSIGNED NULL,
    external_message_id VARCHAR(191) NULL,
    event_type VARCHAR(80) NOT NULL,
    status VARCHAR(40) NOT NULL,
    details TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX(conversation_id,created_at), INDEX(external_message_id), INDEX(status,created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).then(()=>undefined).catch(e=>{ready=null;throw e});
  return ready;
}
export async function agentEvent(conversationId:number|null, externalMessageId:string|null, eventType:string, status:string, details?:unknown){
  try{
    await ensureAgentEvents();
    const text=details==null?null:redactDiagnostic(typeof details==='string'?details:JSON.stringify(details));
    const [inserted]:any=await db().execute('INSERT INTO ai_agent_events(conversation_id,external_message_id,event_type,status,details) VALUES(?,?,?,?,?)',[conversationId,externalMessageId,eventType,status,text?.slice(0,12000)||null]);
    const eventId=Number(inserted?.insertId||0);
    if(eventId&&classifyAgentEvent(eventType,status,details)){
      await import('./automatic-supervision').then(m=>m.observeAgentEvent({
        eventId,conversationId,eventType,status,details:details==null?null:(typeof details==='string'?details:details),
      })).catch(()=>null);
    }
    return eventId||null;
  }catch(e){console.error('AGENT_EVENT_LOG',e);return null}
}
export async function recentAgentEvents(limit=100){
  await ensureAgentEvents();
  const n=Math.max(1,Math.min(500,limit));
  return rows<any>(`SELECT e.*,c.channel,c.external_user_id,cu.full_name FROM ai_agent_events e LEFT JOIN conversations c ON c.id=e.conversation_id LEFT JOIN customers cu ON cu.id=c.customer_id ORDER BY e.id DESC LIMIT ${n}`);
}
