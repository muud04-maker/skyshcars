import {createHash,randomUUID,timingSafeEqual} from 'crypto';
import {db, one, rows} from './db';
export async function ensureGroupReaderSchema(){
 await db().execute(`CREATE TABLE IF NOT EXISTS whatsapp_group_sources(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_name VARCHAR(191) NOT NULL,
  group_external_id VARCHAR(191) NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NULL,
  last_seen_at DATETIME NULL,
  last_message_id VARCHAR(191) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_group_name(group_name), INDEX(enabled), INDEX(last_seen_at)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await db().execute(`CREATE TABLE IF NOT EXISTS whatsapp_group_bridge_status(
  bridge_id VARCHAR(80) PRIMARY KEY,
  status VARCHAR(40) NOT NULL,
  whatsapp_account VARCHAR(191) NULL,
  visible_groups INT NULL,
  app_version VARCHAR(40) NULL,
  details TEXT NULL,
  last_heartbeat_at DATETIME NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await db().execute(`CREATE TABLE IF NOT EXISTS whatsapp_group_checkpoints(
  bridge_id VARCHAR(80) NOT NULL,
  group_id VARCHAR(191) NOT NULL,
  group_name VARCHAR(191) NULL,
  last_message_id VARCHAR(191) NULL,
  last_message_timestamp BIGINT NULL,
  last_successful_sync_at DATETIME NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY(bridge_id,group_id),
  INDEX(last_successful_sync_at)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await db().execute(`CREATE TABLE IF NOT EXISTS whatsapp_sync_runs(
  run_id VARCHAR(80) PRIMARY KEY,
  bridge_id VARCHAR(80) NOT NULL,
  group_id VARCHAR(191) NULL,
  group_name VARCHAR(191) NULL,
  state ENUM('running','succeeded','failed','interrupted') NOT NULL DEFAULT 'running',
  messages_received INT UNSIGNED NOT NULL DEFAULT 0,
  media_received INT UNSIGNED NOT NULL DEFAULT 0,
  website_saved BOOLEAN NOT NULL DEFAULT FALSE,
  started_at DATETIME NOT NULL,
  finished_at DATETIME NULL,
  error VARCHAR(1000) NULL,
  details JSON NULL,
  INDEX(bridge_id,started_at), INDEX(state,started_at)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 await db().execute(`CREATE TABLE IF NOT EXISTS whatsapp_group_sync_requests(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id VARCHAR(80) NOT NULL UNIQUE,
  bridge_id VARCHAR(80) NOT NULL,
  requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  claimed_at DATETIME NULL,
  completed_at DATETIME NULL,
  state ENUM('pending','claimed','completed','failed') NOT NULL DEFAULT 'pending',
  error VARCHAR(1000) NULL,
  INDEX(bridge_id,state,requested_at)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 // Default authorized inventory group from the existing Sky Cars workflow.
 await db().execute(`INSERT IGNORE INTO whatsapp_group_sources(group_name,enabled,notes) VALUES('Sky cars motorcycles',1,'Primary Sky Cars inventory group')`);
 await db().execute(`UPDATE whatsapp_group_sources SET group_external_id='120363429404519527@g.us'
   WHERE LOWER(group_name)=LOWER('Sky cars motorcycles') AND (group_external_id IS NULL OR group_external_id='')`);
}
export async function listGroupSources(){await ensureGroupReaderSchema();return rows<any>(`SELECT * FROM whatsapp_group_sources ORDER BY enabled DESC,group_name`)}
export async function listBridgeStatus(){await ensureGroupReaderSchema();return rows<any>(`SELECT * FROM whatsapp_group_bridge_status ORDER BY last_heartbeat_at DESC`)}
export async function enabledGroupNames(){await ensureGroupReaderSchema();const r=await rows<any>(`SELECT group_name,group_external_id FROM whatsapp_group_sources WHERE enabled=1 ORDER BY id`);return r}
export async function isGroupAllowed(groupName:string,groupId?:string|null){
  await ensureGroupReaderSchema();
  const n=String(groupName||'').trim(),gid=String(groupId||'').trim();
  if(!n)return false;
  const r:any=await one(`SELECT id,group_external_id FROM whatsapp_group_sources WHERE enabled=1
    AND ((group_external_id<>'' AND group_external_id=?) OR LOWER(group_name)=LOWER(?)) LIMIT 1`,[gid,n]);
  if(!r)return false;
  // Once a group has been discovered and pinned, only that exact WhatsApp ID is accepted.
  // A renamed or lookalike group cannot inherit access merely by using the same display name.
  const pinned=String(r.group_external_id||'').trim();
  return pinned?!!gid&&pinned===gid:true;
}
export async function touchGroup(groupName:string,messageId?:string|null,groupId?:string|null){
  await ensureGroupReaderSchema();
  const n=String(groupName||'').trim(),gid=String(groupId||'').trim();
  await db().execute(`UPDATE whatsapp_group_sources SET last_seen_at=NOW(),last_message_id=COALESCE(?,last_message_id),
    group_external_id=COALESCE(NULLIF(group_external_id,''),NULLIF(?,''))
    WHERE enabled=1 AND ((group_external_id<>'' AND group_external_id=?) OR ((group_external_id IS NULL OR group_external_id='') AND LOWER(group_name)=LOWER(?)))`,
    [messageId||null,gid,gid,n]);
}
/**
 * Pin an authorized group's WhatsApp ID after a linked device reports its chats.
 * Matching is deliberately exact and unique: an ambiguous display name is never pinned.
 */
export async function discoverAndLockGroups(candidates:any[]){
  await ensureGroupReaderSchema();
  const seen=(Array.isArray(candidates)?candidates:[]).map(x=>({
    id:String(x?.id||'').trim(),
    name:String(x?.name||'').trim(),
  })).filter(x=>x.id&&x.name);
  const configured=await rows<any>(`SELECT id,group_name,group_external_id FROM whatsapp_group_sources WHERE enabled=1 ORDER BY id`);
  const results:any[]=[];
  for(const group of configured){
    const name=String(group.group_name||'').trim().toLowerCase();
    const current=String(group.group_external_id||'').trim();
    const matches=seen.filter(x=>x.name.trim().toLowerCase()===name);
    if(current){
      results.push({group_name:group.group_name,group_external_id:current,status:matches.some(x=>x.id===current)?'locked':'configured_id_not_visible'});
      continue;
    }
    if(matches.length===1){
      const [u]:any=await db().execute(`UPDATE whatsapp_group_sources SET group_external_id=? WHERE id=? AND (group_external_id IS NULL OR group_external_id='')`,[matches[0].id,group.id]);
      results.push({group_name:group.group_name,group_external_id:matches[0].id,status:Number(u.affectedRows)?'locked':'already_locked'});
    }else{
      results.push({group_name:group.group_name,group_external_id:null,status:matches.length?'ambiguous_name':'not_found'});
    }
  }
  return results;
}
export async function upsertBridgeHeartbeat(p:any){await ensureGroupReaderSchema();const id=String(p.bridgeId||'primary').slice(0,80);await db().execute(`INSERT INTO whatsapp_group_bridge_status(bridge_id,status,whatsapp_account,visible_groups,app_version,details,last_heartbeat_at) VALUES(?,?,?,?,?,?,NOW()) ON DUPLICATE KEY UPDATE status=VALUES(status),whatsapp_account=VALUES(whatsapp_account),visible_groups=VALUES(visible_groups),app_version=VALUES(app_version),details=VALUES(details),last_heartbeat_at=NOW()`,[id,String(p.status||'online').slice(0,40),p.whatsappAccount?String(p.whatsappAccount).slice(0,191):null,Number.isFinite(Number(p.visibleGroups))?Number(p.visibleGroups):null,String(p.version||'27').slice(0,40),JSON.stringify(p.details||{})]);return {ok:true}}
export async function saveGroupSource(p:any){await ensureGroupReaderSchema();const name=String(p.group_name||'').trim().slice(0,191);if(!name)throw new Error('Group name required');if(p.id){await db().execute(`UPDATE whatsapp_group_sources SET group_name=?,group_external_id=?,enabled=?,notes=? WHERE id=?`,[name,String(p.group_external_id||'').trim()||null,p.enabled?1:0,String(p.notes||'').trim()||null,Number(p.id)]);return {ok:true,id:Number(p.id)}}const [r]:any=await db().execute(`INSERT INTO whatsapp_group_sources(group_name,group_external_id,enabled,notes) VALUES(?,?,?,?)`,[name,String(p.group_external_id||'').trim()||null,p.enabled===false?0:1,String(p.notes||'').trim()||null]);return {ok:true,id:Number(r.insertId)}}
export async function deleteGroupSource(id:number){await ensureGroupReaderSchema();await db().execute(`DELETE FROM whatsapp_group_sources WHERE id=?`,[id]);return {ok:true}}

/** Constant-time check of the bridge's x-sky-secret header against WHATSAPP_SERVICE_SECRET. */
export function bridgeAuthorized(req:Request){
 const secret=String(process.env.WHATSAPP_SERVICE_SECRET||'');const given=String(req.headers.get('x-sky-secret')||'');
 if(!secret||!given)return false;
 const a=createHash('sha256').update(secret).digest(),b=createHash('sha256').update(given).digest();
 return timingSafeEqual(a,b);
}
/** Bridge health from the last heartbeat: online only if it reported "online" within 3 minutes. */
export function bridgeHealth(b:any){
 if(!b?.last_heartbeat_at)return {state:'never',online:false,minutes:null as number|null};
 const minutes=Math.floor((Date.now()-new Date(b.last_heartbeat_at).getTime())/60000);
 const online=minutes<3&&b.status==='online';
 return {state:minutes>=3?'stale':String(b.status||'unknown'),online,minutes};
}

function safeJson(value:any){
  if(value===null||value===undefined)return {};
  if(typeof value==='object')return value;
  try{return JSON.parse(String(value))}catch{return{}}
}

export async function saveSyncCheckpoint(p:any){
  await ensureGroupReaderSchema();
  const bridgeId=String(p.bridgeId||'primary').slice(0,80);
  const groupId=String(p.groupId||'').trim().slice(0,191);
  if(!groupId)throw new Error('groupId is required');
  const timestamp=Number(p.lastMessageTimestamp);
  await db().execute(`INSERT INTO whatsapp_group_checkpoints(
    bridge_id,group_id,group_name,last_message_id,last_message_timestamp,last_successful_sync_at
  ) VALUES(?,?,?,?,?,IF(?=1,NOW(),NULL))
  ON DUPLICATE KEY UPDATE group_name=COALESCE(VALUES(group_name),group_name),
    last_message_id=COALESCE(VALUES(last_message_id),last_message_id),
    last_message_timestamp=GREATEST(COALESCE(last_message_timestamp,0),COALESCE(VALUES(last_message_timestamp),0)),
    last_successful_sync_at=IF(?=1,NOW(),last_successful_sync_at)`,
  [bridgeId,groupId,String(p.groupName||'').slice(0,191)||null,String(p.lastMessageId||'').slice(0,191)||null,
    Number.isFinite(timestamp)?Math.floor(timestamp):null,p.success===true?1:0,p.success===true?1:0]);
  return {ok:true};
}

export async function groupReaderCheckpoints(bridgeId='primary'){
  await ensureGroupReaderSchema();
  return rows<any>('SELECT * FROM whatsapp_group_checkpoints WHERE bridge_id=? ORDER BY group_id',[String(bridgeId).slice(0,80)]);
}

export async function startSyncRun(p:any){
  await ensureGroupReaderSchema();
  const runId=String(p.runId||randomUUID()).slice(0,80);
  const bridgeId=String(p.bridgeId||'primary').slice(0,80);
  await db().execute(`INSERT INTO whatsapp_sync_runs(run_id,bridge_id,group_id,group_name,state,started_at,details)
    VALUES(?,?,?,?, 'running',NOW(),?) ON DUPLICATE KEY UPDATE state='running',finished_at=NULL,error=NULL`,
  [runId,bridgeId,String(p.groupId||'').slice(0,191)||null,String(p.groupName||'').slice(0,191)||null,JSON.stringify(p.details||{})]);
  return {ok:true,runId};
}

/**
 * A run is succeeded only when the bridge explicitly proves that all received data reached the
 * website. `websiteSaved=false` or `mediaComplete=false` is recorded as failed, never silently green.
 */
export async function finishSyncRun(p:any){
  await ensureGroupReaderSchema();
  const runId=String(p.runId||'').slice(0,80),bridgeId=String(p.bridgeId||'primary').slice(0,80);
  if(!runId)throw new Error('runId is required');
  const success=p.success===true&&p.websiteSaved===true&&p.mediaComplete!==false;
  const state=success?'succeeded':(p.interrupted?'interrupted':'failed');
  const error=success?null:String(p.error||'Required messages/media were not confirmed as saved').slice(0,1000);
  await db().execute(`INSERT INTO whatsapp_sync_runs(run_id,bridge_id,group_id,group_name,state,messages_received,media_received,
      website_saved,started_at,finished_at,error,details)
    VALUES(?,?,?,?,?,?,?,?,COALESCE(?,NOW()),NOW(),?,?)
    ON DUPLICATE KEY UPDATE state=VALUES(state),messages_received=GREATEST(messages_received,VALUES(messages_received)),
      media_received=GREATEST(media_received,VALUES(media_received)),website_saved=VALUES(website_saved),
      finished_at=NOW(),error=VALUES(error),details=VALUES(details)`,
  [runId,bridgeId,String(p.groupId||'').slice(0,191)||null,String(p.groupName||'').slice(0,191)||null,state,
    Math.max(0,Number(p.messagesReceived)||0),Math.max(0,Number(p.mediaReceived)||0),p.websiteSaved===true?1:0,
    p.startedAt?new Date(String(p.startedAt)):null,error,JSON.stringify(p.details||{})]);
  if(success){
    const checkpoint=p.checkpoint||{};
    if(checkpoint.groupId){
      await saveSyncCheckpoint({bridgeId,groupId:checkpoint.groupId,groupName:checkpoint.groupName,
        lastMessageId:checkpoint.lastMessageId,lastMessageTimestamp:checkpoint.lastMessageTimestamp,success:true});
    }
    await db().execute(`UPDATE whatsapp_group_sync_requests SET state='completed',completed_at=NOW()
      WHERE bridge_id=? AND state IN ('pending','claimed')`,[bridgeId]);
  }
  return {ok:true,runId,state};
}

export async function requestManualSync(bridgeId='primary'){
  await ensureGroupReaderSchema();
  const requestId=randomUUID();
  await db().execute(`INSERT INTO whatsapp_group_sync_requests(request_id,bridge_id,state) VALUES(?,?,'pending')`,
    [requestId,String(bridgeId||'primary').slice(0,80)]);
  return {ok:true,requestId,status:'pending'};
}

export async function pendingManualSync(bridgeId='primary'){
  await ensureGroupReaderSchema();
  await db().execute(`UPDATE whatsapp_group_sync_requests SET state='pending',claimed_at=NULL
    WHERE bridge_id=? AND state='claimed' AND claimed_at < (NOW() - INTERVAL 10 MINUTE)`,[String(bridgeId||'primary').slice(0,80)]);
  const row:any=await one<any>(`SELECT request_id,requested_at FROM whatsapp_group_sync_requests
    WHERE bridge_id=? AND state='pending' ORDER BY id LIMIT 1`,[String(bridgeId||'primary').slice(0,80)]);
  if(!row)return null;
  await db().execute("UPDATE whatsapp_group_sync_requests SET state='claimed',claimed_at=NOW() WHERE request_id=? AND state='pending'",[row.request_id]);
  return {requestId:row.request_id,requestedAt:row.requested_at};
}

export async function syncRunStatus(bridgeId:string='primary'){
  await ensureGroupReaderSchema();
  return rows<any>('SELECT * FROM whatsapp_sync_runs WHERE bridge_id=? ORDER BY started_at DESC LIMIT 30',[String(bridgeId)]);
}

export async function nextScheduledSync(){
  const now=new Date();
  const next=new Date(now);
  next.setUTCMinutes(0,0,0);
  if(next<=now)next.setUTCHours(next.getUTCHours()+1);
  return next.toISOString();
}

export async function groupReaderDashboard(){
  await ensureGroupReaderSchema();
  const [groups,bridges,runs,latest,counts,changes]=await Promise.all([
    listGroupSources(),listBridgeStatus(),syncRunStatus('primary'),
    one<any>(`SELECT MAX(COALESCE(finished_at,started_at)) at FROM whatsapp_sync_runs WHERE state='succeeded'`).catch(()=>null),
    one<any>(`SELECT
      SUM(match_status='new') new_vehicles,
      SUM(match_status='confirmed') existing_vehicles,
      SUM(match_status='possible') possible_duplicates,
      SUM(review_status='pending') pending_review
      FROM inventory_import_items WHERE source='whatsapp_group'`).catch(()=>null),
    one<any>(`SELECT SUM(change_type='price_change' AND status='pending') price_updates,
      SUM(change_type='additional_photo' AND status='pending') additional_photos,
      SUM(change_type='availability_change' AND status='pending') availability_updates
      FROM inventory_change_proposals`).catch(()=>null),
  ]);
  const publications=await one<any>(`SELECT SUM(status='sent') published,SUM(status='failed') failed FROM social_publish_log`).catch(()=>null);
  const bridge=bridges[0]||null;
  const bridgeDetails=safeJson(bridge?.details);
  const scheduled=Number(bridgeDetails.readerWindowMinutes)>0;
  return {
    groups,bridges,
    health:{bridge:bridgeHealth(bridge),lastSuccessfulSync:latest?.at||null,nextScheduledSync:scheduled?nextScheduledSync():null,
      schedule:scheduled?'10 minutes at the top of each hour via the external VPS timer':'Persistent external reader; no bounded schedule is currently reported'},
    stats:{newVehicles:Number(counts?.new_vehicles||0),existingVehicles:Number(counts?.existing_vehicles||0),
      possibleDuplicates:Number(counts?.possible_duplicates||0),pendingApproval:Number(counts?.pending_review||0),
      priceUpdates:Number(changes?.price_updates||0),additionalPhotos:Number(changes?.additional_photos||0),
      availabilityUpdates:Number(changes?.availability_updates||0),publishedVehicles:Number(publications?.published||0),
      failedPublications:Number(publications?.failed||0)},
    runs,
  };
}


/** Authorized WhatsApp 1:1 supplier contacts (additive; does not change the group reader allow-list). */
export async function ensureSupplierSourceSchema(){
  await ensureGroupReaderSchema();
  await db().execute(`CREATE TABLE IF NOT EXISTS whatsapp_supplier_sources(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    phone VARCHAR(32) NOT NULL,
    display_name VARCHAR(191) NULL,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    verification_status VARCHAR(20) NOT NULL DEFAULT 'unverified',
    verification_note VARCHAR(500) NULL,
    verified_at DATETIME NULL,
    verified_by VARCHAR(191) NULL,
    notes TEXT NULL,
    last_seen_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_supplier_source_phone(phone), INDEX(enabled,last_seen_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}
export function supplierPhoneDigits(value:unknown){const d=String(value||'').replace(/\D/g,'');return d.length>=7&&d.length<=15?d:'';}
export async function listSupplierSources(){await ensureSupplierSourceSchema();return rows<any>('SELECT * FROM whatsapp_supplier_sources ORDER BY enabled DESC,id DESC');}
export async function enabledSupplierContacts(){await ensureSupplierSourceSchema();return rows<any>('SELECT phone,display_name FROM whatsapp_supplier_sources WHERE enabled=1 AND verification_status=\'verified\' ORDER BY id');}
export async function isSupplierContactAllowed(groupName:string,groupId?:string|null){
  await ensureSupplierSourceSchema();
  const gid=String(groupId||'').trim();
  if(!gid||gid.endsWith('@g.us'))return false;
  const digits:String=supplierPhoneDigits(gid.split('@')[0]);
  if(!digits)return false;
  const r:any=await one<any>('SELECT id,phone FROM whatsapp_supplier_sources WHERE enabled=1 AND verification_status=\'verified\' AND phone=? LIMIT 1',[digits]);
  return !!r;
}
export async function touchSupplierContact(groupId:string,messageId?:string|null){
  await ensureSupplierSourceSchema();
  const digits=supplierPhoneDigits(String(groupId||'').split('@')[0]);
  if(!digits)return;
  await db().execute('UPDATE whatsapp_supplier_sources SET last_seen_at=NOW() WHERE enabled=1 AND phone=?',[digits]).catch(()=>null);
}
export async function saveSupplierSource(p:any){
  await ensureSupplierSourceSchema();
  const phone=supplierPhoneDigits(p.phone);
  if(!phone)throw new Error('A valid international phone number (digits) is required');
  const name=String(p.display_name||'').trim().slice(0,191)||null;
  const enabled=p.enabled?1:0;
  const verification=p.verification_status==='verified'?'verified':'unverified';
  const note=String(p.verification_note||'').trim().slice(0,500)||null;
  if(p.id){
    await db().execute('UPDATE whatsapp_supplier_sources SET phone=?,display_name=?,enabled=?,verification_status=?,verification_note=?,notes=?,verified_at=IF(?=\'verified\',COALESCE(verified_at,NOW()),verified_at),verified_by=IF(?=\'verified\',COALESCE(verified_by,?),verified_by) WHERE id=?',
      [phone,name,enabled,verification,note,String(p.notes||'').trim().slice(0,2000)||null,verification,verification,String(p.actor||'admin').slice(0,191),Number(p.id)]);
    return {ok:true,id:Number(p.id)};
  }
  const [r]:any=await db().execute('INSERT INTO whatsapp_supplier_sources(phone,display_name,enabled,verification_status,verification_note,verified_at,verified_by,notes) VALUES(?,?,?,?,?,IF(?=\'verified\',NOW(),NULL),IF(?=\'verified\',?,NULL),?) ON DUPLICATE KEY UPDATE display_name=VALUES(display_name),enabled=VALUES(enabled),verification_status=VALUES(verification_status),verification_note=VALUES(verification_note),notes=VALUES(notes)',
    [phone,name,enabled,verification,note,verification,verification,String(p.actor||'admin').slice(0,191),String(p.notes||'').trim().slice(0,2000)||null]);
  return {ok:true,id:Number(r.insertId||0)};
}
export async function deleteSupplierSource(id:number){await ensureSupplierSourceSchema();await db().execute('DELETE FROM whatsapp_supplier_sources WHERE id=?',[Number(id)]);return {ok:true};}


/** Verified WhatsApp group members (reported by the linked local bridge only). */
export async function ensureWhatsAppGroupMembersSchema(){
  await ensureGroupReaderSchema();
  await db().execute(`CREATE TABLE IF NOT EXISTS whatsapp_group_members(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    group_id VARCHAR(191) NOT NULL,
    group_name VARCHAR(191) NULL,
    participant_id VARCHAR(191) NOT NULL,
    phone VARCHAR(32) NULL,
    display_name VARCHAR(191) NULL,
    member_role VARCHAR(20) NULL,
    is_admin TINYINT NOT NULL DEFAULT 0,
    customer_id BIGINT UNSIGNED NULL,
    active TINYINT NOT NULL DEFAULT 1,
    first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_group_participant(group_id,participant_id), INDEX(group_id,active), INDEX(customer_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await db().execute(`CREATE TABLE IF NOT EXISTS whatsapp_group_membership_events(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    group_id VARCHAR(191) NOT NULL, participant_id VARCHAR(191) NOT NULL,
    display_name VARCHAR(191) NULL, change_type VARCHAR(20) NOT NULL,
    details VARCHAR(500) NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX(group_id,created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}
export async function migrateWhatsAppGroupMemberRoles(){await ensureWhatsAppGroupMembersSchema();try{await db().execute('ALTER TABLE whatsapp_group_members CHANGE COLUMN `role` member_role VARCHAR(20) NULL');}catch{}}
export async function saveWhatsAppGroupMembers(payload:any){
  await ensureWhatsAppGroupMembersSchema(); await migrateWhatsAppGroupMemberRoles();
  const groupId=String(payload.groupId||'').trim().slice(0,191);
  if(!groupId) throw new Error('group_id required');
  const groupName=String(payload.groupName||'').trim().slice(0,191)||null;
  const participants=Array.isArray(payload.participants)?payload.participants:[];
  const previous=await rows<any>('SELECT participant_id,display_name,member_role FROM whatsapp_group_members WHERE group_id=? AND active=1',[groupId]);
  const prev=new Map(previous.map((r:any)=>[String(r.participant_id),r]));
  const seen=new Set<string>();
  let matched=0;
  for(const part of participants){
    const pid=String(part.id||part.participant_id||'').slice(0,191); if(!pid) continue; seen.add(pid);
    const phoneRaw=String(part.phone||pid.split('@')[0]).replace(/\D/g,'').slice(0,15)||null;
    let customerId:number|null=null;
    if(phoneRaw){ const c:any=await one<any>("SELECT id FROM customers WHERE REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(phone,'+',''),' ',''),'-',''),'(',''),')','')=? OR phone=? LIMIT 1",[phoneRaw,'+'+phoneRaw]).catch(()=>null); customerId=c?.id||null; }
    if(customerId) matched++;
    const role=String(part.role||'member').slice(0,20);
    await db().execute(`INSERT INTO whatsapp_group_members(group_id,group_name,participant_id,phone,display_name,member_role,is_admin,customer_id,active,first_seen_at,last_seen_at)
      VALUES(?,?,?,?,?,?,?,?,1,NOW(),NOW()) ON DUPLICATE KEY UPDATE group_name=VALUES(group_name),phone=VALUES(phone),display_name=VALUES(display_name),
      member_role=VALUES(member_role),is_admin=VALUES(is_admin),customer_id=VALUES(customer_id),active=1,last_seen_at=NOW()`,
      [groupId,groupName,pid,phoneRaw,String(part.display_name||part.name||'').slice(0,191)||null,role,role.includes('admin')?1:0,customerId]);
    const old:any=prev.get(pid);
    if(!old) await db().execute('INSERT INTO whatsapp_group_membership_events(group_id,participant_id,display_name,change_type,details) VALUES(?,?,?,?,?)',[groupId,pid,String(part.display_name||'').slice(0,191)||null,'added','First verified participant snapshot']).catch(()=>null);
    else if(String(old.member_role||'')!==role) await db().execute('INSERT INTO whatsapp_group_membership_events(group_id,participant_id,display_name,change_type,details) VALUES(?,?,?,?,?)',[groupId,pid,String(part.display_name||'').slice(0,191)||null,'role_changed',String(old.member_role||'')+' -> '+role]).catch(()=>null);
  }
  for(const [pid,old] of prev){ if(seen.has(pid)) continue; await db().execute('UPDATE whatsapp_group_members SET active=0,updated_at=NOW() WHERE group_id=? AND participant_id=?',[groupId,pid]).catch(()=>null); await db().execute('INSERT INTO whatsapp_group_membership_events(group_id,participant_id,display_name,change_type,details) VALUES(?,?,?,?,?)',[groupId,pid,(old as any).display_name||null,'removed','Not present in latest verified participant snapshot']).catch(()=>null); }
  await db().execute('UPDATE whatsapp_group_sources SET last_seen_at=NOW() WHERE group_external_id=?',[groupId]).catch(()=>null);
  return {ok:true,group_id:groupId,participants:seen.size,customer_matches:matched};
}
export async function listWhatsAppGroupMembers(){await ensureWhatsAppGroupMembersSchema(); await migrateWhatsAppGroupMemberRoles();return rows<any>(`SELECT m.id,m.group_id,m.group_name,m.participant_id,m.phone,m.display_name,m.member_role,m.is_admin,m.customer_id,m.active,m.first_seen_at,m.last_seen_at,c.full_name customer_name,c.phone customer_phone FROM whatsapp_group_members m LEFT JOIN customers c ON c.id=m.customer_id WHERE m.active=1 ORDER BY m.group_id,m.is_admin DESC,m.display_name LIMIT 2000`);}
export async function listWhatsAppGroupMembershipEvents(limit=100){await ensureWhatsAppGroupMembersSchema();return rows<any>(`SELECT * FROM whatsapp_group_membership_events ORDER BY id DESC LIMIT ${Math.max(1,Math.min(500,Number(limit)||100))}`);}
