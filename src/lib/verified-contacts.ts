import { createHash } from 'node:crypto';
import { db, one, rows, lim } from './db';
import { downloadWhatsAppMedia } from './meta';
import { saveBlob } from './media-store';
import { storedMediaBuffer } from './inventory-memory';
import { createGroupImport, reviewGroupImport, publicDescription } from './group-import';
import { decideTelegramAutoPublish } from './telegram-rules';
import { isAutomationPaused } from './automation-pause';
import { publishVehicleToFacebook } from './social';

export const VERIFIED_CONTACT_CATEGORIES = ['car', 'motorcycle', 'truck', 'van', 'bus', 'machinery'];
export const VERIFIED_CONTACT_PRICING_RULE = 'Use the supplier-extracted USD price exactly; no automatic markup.';

let schemaReady: Promise<void> | null = null;

export function ensureVerifiedContactsSchema() {
  if (!schemaReady) schemaReady = (async () => {
    await db().execute("CREATE TABLE IF NOT EXISTS whatsapp_verified_contacts(" +
      "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY," +
      "phone VARCHAR(32) NOT NULL," +
      "contact_name VARCHAR(191) NULL," +
      "supplier_name VARCHAR(191) NULL," +
      "conversation_id BIGINT UNSIGNED NULL," +
      "customer_id BIGINT UNSIGNED NULL," +
      "authorization_status ENUM('pending','verified','revoked') NOT NULL DEFAULT 'pending'," +
      "authorized_at DATETIME NULL," +
      "authorized_by VARCHAR(191) NULL," +
      "active TINYINT(1) NOT NULL DEFAULT 1," +
      "auto_website TINYINT(1) NOT NULL DEFAULT 0," +
      "auto_facebook TINYINT(1) NOT NULL DEFAULT 0," +
      "review_mode ENUM('manual','automatic') NOT NULL DEFAULT 'manual'," +
      "category_permissions JSON NULL," +
      "pricing_rule VARCHAR(500) NULL," +
      "notes TEXT NULL," +
      "last_message_at DATETIME NULL," +
      "updated_by VARCHAR(191) NULL," +
      "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP," +
      "updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP," +
      "UNIQUE KEY uq_verified_contact_phone(phone)," +
      "KEY idx_verified_contact_active(active,authorization_status)," +
      "KEY idx_verified_contact_conversation(conversation_id)" +
      ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    await db().execute("CREATE TABLE IF NOT EXISTS whatsapp_verified_batches(" +
      "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY," +
      "contact_id BIGINT UNSIGNED NOT NULL," +
      "state ENUM('open','processing','completed','ignored','failed') NOT NULL DEFAULT 'open'," +
      "due_at DATETIME NOT NULL," +
      "attempts INT UNSIGNED NOT NULL DEFAULT 0," +
      "last_error VARCHAR(1000) NULL," +
      "import_item_id BIGINT UNSIGNED NULL," +
      "auto_result JSON NULL," +
      "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP," +
      "updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP," +
      "KEY idx_verified_batch_due(state,due_at), KEY idx_verified_batch_contact(contact_id)" +
      ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    await db().execute("CREATE TABLE IF NOT EXISTS whatsapp_verified_messages(" +
      "id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY," +
      "contact_id BIGINT UNSIGNED NOT NULL," +
      "conversation_id BIGINT UNSIGNED NULL," +
      "message_db_id BIGINT UNSIGNED NULL," +
      "whatsapp_message_id VARCHAR(191) NOT NULL," +
      "message_type VARCHAR(30) NOT NULL," +
      "text_body TEXT NULL," +
      "media_id VARCHAR(191) NULL," +
      "media_mime_type VARCHAR(100) NULL," +
      "stored_media_url TEXT NULL," +
      "batch_id BIGINT UNSIGNED NULL," +
      "state ENUM('received','batched','processed','ignored','failed') NOT NULL DEFAULT 'received'," +
      "import_item_id BIGINT UNSIGNED NULL," +
      "error VARCHAR(500) NULL," +
      "raw_payload JSON NULL," +
      "received_at DATETIME NULL," +
      "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP," +
      "updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP," +
      "UNIQUE KEY uq_verified_wa_message(whatsapp_message_id)," +
      "KEY idx_verified_message_contact(contact_id,created_at), KEY idx_verified_message_batch(batch_id)" +
      ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    try { await db().execute('ALTER TABLE inventory_import_items ADD COLUMN verified_contact_id BIGINT UNSIGNED NULL, ADD INDEX idx_import_verified_contact(verified_contact_id)'); }
    catch (e:any) { if (e?.code !== 'ER_DUP_FIELDNAME') throw e; }

    // Already-verified legacy supplier records were explicitly checked by the owner earlier.
    // Display names alone never authorize anyone: only records that carry a verification timestamp/note are migrated.
    try {
      await db().execute("INSERT IGNORE INTO whatsapp_verified_contacts(phone,contact_name,supplier_name,conversation_id,customer_id,authorization_status,authorized_at,authorized_by,active,auto_website,auto_facebook,review_mode,category_permissions,pricing_rule,notes,updated_by) " +
        "SELECT s.phone,s.display_name,s.display_name,c.id,c.customer_id,'verified',COALESCE(s.verified_at,NOW()),COALESCE(s.verified_by,'legacy-verified'),CASE WHEN s.enabled=1 THEN 1 ELSE 0 END,1,0,'automatic',?,?,?, 'legacy-supplier-source-migration' " +
        "FROM whatsapp_supplier_sources s LEFT JOIN conversations c ON c.channel='whatsapp' AND c.external_user_id=s.phone " +
        "WHERE s.verification_status='verified' AND COALESCE(s.verified_at,s.verification_note) IS NOT NULL",
        [JSON.stringify(VERIFIED_CONTACT_CATEGORIES), VERIFIED_CONTACT_PRICING_RULE, 'Migrated from the existing owner-verified supplier source; verified before Verified Contacts existed.']);
    } catch (e) { console.error('VERIFIED_CONTACT_LEGACY_MIGRATION', e); }
  })().catch((e) => { schemaReady = null; throw e; });
  return schemaReady;
}

export function normalizeVerifiedPhone(value: any) {
  return String(value || '').replace(/\D/g, '').slice(0, 20);
}

export function verifiedMessageText(m: any) {
  if (!m) return '';
  if (m.type === 'text') return String(m.text?.body || '').trim();
  if (m.type === 'image') return String(m.image?.caption || '').trim();
  if (m.type === 'video') return String(m.video?.caption || '').trim();
  if (m.type === 'document') return String(m.document?.caption || '').trim();
  if (m.type === 'button') return String(m.button?.text || '').trim();
  if (m.type === 'interactive') return String(m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '').trim();
  return '';
}

export function looksLikeVerifiedListingStart(text: any) {
  const t = String(text || '');
  return t.length >= 15 && /(?:\$\s*[0-9]|\bUSD\b)/i.test(t) && /\b(?:19[89]\d|20[0-3]\d)\b/.test(t);
}

function verifiedMedia(m: any) {
  const kind = String(m?.type || '');
  const payload = kind === 'image' ? m.image : kind === 'video' ? m.video : kind === 'audio' ? m.audio : kind === 'document' ? m.document : null;
  const id = String(payload?.id || '').trim();
  if (!id) return null;
  return { kind, id, mimeType: String(payload?.mime_type || payload?.mimeType || '').trim() || null };
}

export async function getVerifiedContactByPhone(phoneAny: any) {
  await ensureVerifiedContactsSchema();
  const phone = normalizeVerifiedPhone(phoneAny);
  if (!phone) return null;
  return one<any>('SELECT * FROM whatsapp_verified_contacts WHERE phone=? LIMIT 1', [phone]);
}

export async function getVerifiedContactByConversation(conversationId: any) {
  await ensureVerifiedContactsSchema();
  const id = Number(conversationId || 0);
  if (!id) return null;
  return one<any>('SELECT * FROM whatsapp_verified_contacts WHERE conversation_id=? LIMIT 1', [id]);
}

function parseCategories(v: any) {
  if (Array.isArray(v)) return v.map(String).filter((x) => VERIFIED_CONTACT_CATEGORIES.includes(x));
  if (typeof v === 'string' && v.trim()) { try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(String).filter((x) => VERIFIED_CONTACT_CATEGORIES.includes(x)) : []; } catch { return []; } }
  return [];
}

function contactForJson(c: any) {
  if (!c) return null;
  let cats = parseCategories(c.category_permissions);
  return { ...c, category_permissions: cats.length ? cats : VERIFIED_CONTACT_CATEGORIES, categories: cats.length ? cats : VERIFIED_CONTACT_CATEGORIES, auto_website: !!Number(c.auto_website), auto_facebook: !!Number(c.auto_facebook), active: !!Number(c.active) };
}

export async function listVerifiedContactCandidates(query = '') {
  await ensureVerifiedContactsSchema();
  const q = String(query || '').trim().toLowerCase().replace(/[^a-z0-9+ @._-]/g, '');
  const safe = q.slice(0, 60);
  const where = safe ? " AND (LOWER(COALESCE(cu.full_name,'')) LIKE ? OR c.external_user_id LIKE ? OR LOWER(COALESCE(cu.phone,'')) LIKE ?)" : '';
  const args: any[] = safe ? ['%' + safe + '%', '%' + safe + '%', '%' + safe + '%'] : [];
  return rows<any>("SELECT c.id conversation_id,c.customer_id,c.external_user_id,c.last_message_at,COALESCE(NULLIF(cu.full_name,''),c.external_user_id) contact_name,cu.phone customer_phone," +
    "(SELECT COUNT(*) FROM messages m WHERE m.conversation_id=c.id) message_count," +
    "(SELECT LEFT(m.body,160) FROM messages m WHERE m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1) last_message," +
    "vc.id verified_contact_id,vc.authorization_status,vc.active " +
    "FROM conversations c LEFT JOIN customers cu ON cu.id=c.customer_id " +
    "LEFT JOIN whatsapp_verified_contacts vc ON vc.conversation_id=c.id OR vc.phone=c.external_user_id " +
    "WHERE c.channel='whatsapp' AND c.external_user_id IS NOT NULL AND c.external_user_id<>''" + where +
    " ORDER BY c.last_message_at DESC LIMIT 250", args).catch(() => []);
}

export async function saveVerifiedContact(p: any, actor = 'admin') {
  await ensureVerifiedContactsSchema();
  const id = Number(p?.id || 0);
  const existing: any = id ? await one<any>('SELECT * FROM whatsapp_verified_contacts WHERE id=? LIMIT 1', [id]) : null;
  if (id && !existing) throw new Error('Verified contact not found');
  let conversationId = Number(p?.conversation_id ?? existing?.conversation_id ?? 0) || null;
  let conv: any = null;
  if (conversationId) conv = await one<any>("SELECT c.id,c.customer_id,c.external_user_id,cu.full_name,cu.phone FROM conversations c LEFT JOIN customers cu ON cu.id=c.customer_id WHERE c.id=? AND c.channel='whatsapp' LIMIT 1", [conversationId]);
  let phone = normalizeVerifiedPhone(p?.phone ?? existing?.phone ?? conv?.external_user_id);
  if (!phone) phone = normalizeVerifiedPhone(conv?.external_user_id);
  if (!phone) throw new Error('A WhatsApp phone number is required');
  if (!conv) conv = await one<any>("SELECT c.id,c.customer_id,c.external_user_id,cu.full_name,cu.phone FROM conversations c LEFT JOIN customers cu ON cu.id=c.customer_id WHERE c.channel='whatsapp' AND c.external_user_id=? LIMIT 1", [phone]);
  if (!conversationId && conv?.id) conversationId = Number(conv.id);
  if (!conv) conv = null;
  const catRaw = p?.category_permissions !== undefined ? p.category_permissions : existing ? parseCategories(existing.category_permissions) : VERIFIED_CONTACT_CATEGORIES;
  const cats = (Array.isArray(catRaw) ? catRaw : parseCategories(catRaw)).map(String).filter((x:any) => VERIFIED_CONTACT_CATEGORIES.includes(x));
  const status = ['verified','pending','revoked'].includes(String(p?.authorization_status || '')) ? String(p.authorization_status) : (existing?.authorization_status || 'verified');
  const review = String(p?.review_mode || existing?.review_mode || 'manual') === 'automatic' ? 'automatic' : 'manual';
  const bool = (v:any,f:any) => v === undefined ? f : (v === true || v === 1 || v === '1' || v === 'true') ? 1 : 0;
  const active = bool(p.active, existing ? existing.active : 1);
  const autoWebsite = bool(p.auto_website, existing ? existing.auto_website : 0);
  const autoFacebook = bool(p.auto_facebook, existing ? existing.auto_facebook : 0);
  const contactName = String(p?.contact_name ?? existing?.contact_name ?? conv?.full_name ?? phone).trim().slice(0,191) || phone;
  const supplierName = String(p?.supplier_name ?? existing?.supplier_name ?? contactName).trim().slice(0,191) || contactName;
  const pricingRule = String(p?.pricing_rule ?? existing?.pricing_rule ?? VERIFIED_CONTACT_PRICING_RULE).trim().slice(0,500) || VERIFIED_CONTACT_PRICING_RULE;
  const notes = String(p?.notes ?? existing?.notes ?? '').trim().slice(0,5000) || null;
  const authorizedAt = status === 'verified' ? (existing?.authorized_at || new Date()) : existing?.authorized_at || null;
  const authorizedBy = status === 'verified' ? (existing?.authorized_by || actor) : existing?.authorized_by || null;
  const customerId = conv?.customer_id ?? existing?.customer_id ?? null;
  const lastAt = conv?.last_message_at ?? null;
  if (id) {
    await db().execute("UPDATE whatsapp_verified_contacts SET phone=?,contact_name=?,supplier_name=?,conversation_id=?,customer_id=?,authorization_status=?,authorized_at=?,authorized_by=?,active=?,auto_website=?,auto_facebook=?,review_mode=?,category_permissions=?,pricing_rule=?,notes=?,updated_by=? WHERE id=?",
      [phone,contactName,supplierName,conversationId,customerId,status,authorizedAt,authorizedBy,active,autoWebsite,autoFacebook,review,JSON.stringify(cats),pricingRule,notes,String(actor||'admin').slice(0,191),id]);
    return { ok: true, id, updated: true };
  }
  const [r]: any = await db().execute("INSERT INTO whatsapp_verified_contacts(phone,contact_name,supplier_name,conversation_id,customer_id,authorization_status,authorized_at,authorized_by,active,auto_website,auto_facebook,review_mode,category_permissions,pricing_rule,notes,last_message_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [phone,contactName,supplierName,conversationId,customerId,status,authorizedAt,authorizedBy,active,autoWebsite,autoFacebook,review,JSON.stringify(cats),pricingRule,notes,lastAt,String(actor||'admin').slice(0,191)]);
  return { ok: true, id: Number(r.insertId), created: true };
}

/** The prompt inside a WhatsApp chat: a deliberate owner click, not name-based automation. */
export async function markConversationAsVerified(conversationId: any, actor = 'admin') {
  await ensureVerifiedContactsSchema();
  const cid = Number(conversationId || 0);
  if (!cid) throw new Error('conversation_id is required');
  const conv: any = await one<any>("SELECT c.id,c.customer_id,c.external_user_id,cu.full_name,cu.phone FROM conversations c LEFT JOIN customers cu ON cu.id=c.customer_id WHERE c.id=? AND c.channel='whatsapp' LIMIT 1", [cid]);
  if (!conv) throw new Error('WhatsApp conversation not found');
  const phone = normalizeVerifiedPhone(conv.external_user_id);
  if (!phone) throw new Error('This conversation has no WhatsApp phone number');
  let rec: any = await one<any>('SELECT * FROM whatsapp_verified_contacts WHERE phone=? LIMIT 1', [phone]);
  if (!rec) {
    const out = await saveVerifiedContact({ conversation_id: cid, phone, contact_name: conv.full_name || phone, supplier_name: conv.full_name || phone, authorization_status: 'verified', active: 1, auto_website: 0, auto_facebook: 0, review_mode: 'manual', category_permissions: VERIFIED_CONTACT_CATEGORIES, pricing_rule: VERIFIED_CONTACT_PRICING_RULE }, actor);
    return { ok: true, created: true, id: out.id, phone };
  }
  await db().execute("UPDATE whatsapp_verified_contacts SET conversation_id=COALESCE(conversation_id,?),customer_id=COALESCE(customer_id,?),authorization_status=IF(authorization_status='revoked','verified',authorization_status),authorized_at=COALESCE(authorized_at,NOW()),authorized_by=COALESCE(authorized_by,?),active=1,updated_by=? WHERE id=?",
    [cid, conv.customer_id || null, String(actor || 'admin').slice(0,191), String(actor || 'admin').slice(0,191), rec.id]);
  return { ok: true, created: false, existing: true, id: Number(rec.id), phone, note: 'Contact already exists. Use Verified Contacts to set supplier name, permissions and category rules.' };
}

export async function setVerifiedContactActive(id: any, active: boolean, actor = 'admin') {
  await ensureVerifiedContactsSchema();
  await db().execute('UPDATE whatsapp_verified_contacts SET active=?,updated_by=? WHERE id=?', [active ? 1 : 0, String(actor || 'admin').slice(0,191), Number(id)]);
  return { ok: true, id: Number(id), active: !!active };
}

export async function revokeVerifiedContactAuthorization(id: any, actor = 'admin') {
  await ensureVerifiedContactsSchema();
  await db().execute("UPDATE whatsapp_verified_contacts SET authorization_status='revoked',active=0,auto_website=0,auto_facebook=0,updated_by=? WHERE id=?", [String(actor || 'admin').slice(0,191), Number(id)]);
  return { ok: true, id: Number(id), revoked: true };
}

export async function deleteVerifiedContact(id: any) {
  await ensureVerifiedContactsSchema();
  await db().execute('DELETE FROM whatsapp_verified_contacts WHERE id=?', [Number(id)]);
  return { ok: true, id: Number(id), removed: true };
}

export async function verifiedContactDashboard() {
  await ensureVerifiedContactsSchema();
  const contacts = await rows<any>('SELECT * FROM whatsapp_verified_contacts ORDER BY active DESC,authorization_status,id DESC').catch(() => []);
  let out:any[] = [];
  for (const raw of contacts) {
    const c = contactForJson(raw);
    const ms:any = await one<any>("SELECT COUNT(*) total_messages,SUM(state='processed') processed_messages,SUM(state='ignored') ignored_messages,SUM(state='failed') failed_messages FROM whatsapp_verified_messages WHERE contact_id=?", [c.id]).catch(() => ({}));
    const im:any = await one<any>("SELECT COUNT(*) total_imports,SUM(review_status='approved') approved_imports,SUM(review_status='pending') pending_review,SUM(review_status='rejected') rejected_imports,SUM(match_status='confirmed' OR (duplicate_risk IS NOT NULL AND duplicate_risk>=0.8)) duplicates FROM inventory_import_items WHERE verified_contact_id=?", [c.id]).catch(() => ({}));
    const fb:any = await one<any>("SELECT COUNT(DISTINCT CASE WHEN l.external_id IS NULL OR l.external_id='' THEN CONCAT('log-',l.id) ELSE l.external_id END) sent FROM social_publish_log l JOIN inventory_import_items i ON i.approved_vehicle_id=l.vehicle_id AND i.verified_contact_id=? WHERE l.channel='facebook' AND l.status='sent'", [c.id]).catch(() => ({}));
    const fbf:any = await one<any>("SELECT COUNT(*) failed FROM social_publish_log l JOIN inventory_import_items i ON i.approved_vehicle_id=l.vehicle_id AND i.verified_contact_id=? WHERE l.channel='facebook' AND l.status='failed'", [c.id]).catch(() => ({}));
    const bj:any = await one<any>("SELECT SUM(state='failed') failed_jobs, SUM(state='processing') processing_jobs, SUM(state='open') open_jobs FROM whatsapp_verified_batches WHERE contact_id=?", [c.id]).catch(() => ({}));
    const messages = await rows<any>('SELECT id,whatsapp_message_id,message_type,LEFT(COALESCE(text_body,\'\'),500) text_body,media_mime_type,stored_media_url,batch_id,state,import_item_id,error,received_at,created_at FROM whatsapp_verified_messages WHERE contact_id=? ORDER BY id DESC LIMIT 80', [c.id]).catch(() => []);
    const imports = await rows<any>('SELECT i.id,i.review_status,i.match_status,i.match_type,i.match_confidence,i.duplicate_risk,i.approval_method,i.approved_by,i.approved_vehicle_id,i.vehicle_id,i.source_message_id,i.created_at,i.reviewed_at,i.last_observed_at,' +
      "LEFT(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.proposed_vehicle,'$.brand')),'' ),80) brand,LEFT(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.proposed_vehicle,'$.model')),''),80) model," +
      "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.proposed_vehicle,'$.model_year')),'') model_year," +
      "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(i.proposed_vehicle,'$.price_usd')),'') price_usd," +
      "(SELECT COUNT(*) FROM inventory_import_media im WHERE im.import_item_id=i.id) media_count,v.stock_no,v.status vehicle_status " +
      'FROM inventory_import_items i LEFT JOIN vehicles v ON v.id=COALESCE(i.approved_vehicle_id,i.vehicle_id) WHERE i.verified_contact_id=? ORDER BY i.id DESC LIMIT 60', [c.id]).catch(() => []);
    const batches = await rows<any>('SELECT id,state,attempts,last_error,auto_result,import_item_id,due_at,created_at FROM whatsapp_verified_batches WHERE contact_id=? ORDER BY id DESC LIMIT 30', [c.id]).catch(() => []);
    for (const im of imports) { const vv = Number(im.approved_vehicle_id||im.vehicle_id||0); if (vv) { const fl:any = await one<any>("SELECT status,external_id,details,created_at FROM social_publish_log WHERE vehicle_id=? AND channel='facebook' ORDER BY id DESC LIMIT 1",[vv]).catch(()=>null); if (fl) { im.facebook_status=fl.status; im.facebook_external_id=fl.external_id||null; im.facebook_details=fl.details||null; } } }
    const activities:any[] = [];
    for (const m of messages.slice(0, 12)) activities.push({ kind:'message', at:m.created_at, id:m.id, text:(m.text_body||'['+m.message_type+']').slice(0,180), state:m.state, import_item_id:m.import_item_id });
    for (const i of imports.slice(0, 12)) activities.push({ kind:'import', at:i.created_at, id:i.id, text:(i.brand ? (i.brand+' '+i.model+' '+(i.model_year||'')).trim() : 'Import #'+i.id), state:i.review_status, import_item_id:i.id });
    activities.sort((a,b)=> new Date(String(b.at).replace(' ','T')).getTime()-new Date(String(a.at).replace(' ','T')).getTime());
    out.push({ ...c, stats: {
      total_messages: Number(ms?.total_messages||0), processed_messages: Number(ms?.processed_messages||0), ignored_messages: Number(ms?.ignored_messages||0), failed_messages: Number(ms?.failed_messages||0),
      total_imports: Number(im?.total_imports||0), approved_imports: Number(im?.approved_imports||0), pending_review: Number(im?.pending_review||0), rejected_imports: Number(im?.rejected_imports||0), duplicates: Number(im?.duplicates||0),
      facebook_sent: Number(fb?.sent||0), facebook_failed: Number(fbf?.failed||0), failed_jobs: Number(bj?.failed_jobs||0), processing_jobs: Number(bj?.processing_jobs||0), open_jobs: Number(bj?.open_jobs||0),
    }, messages, imports, activities, batches });
  }
  return out;
}

export async function recordVerifiedContactInbound(contact:any, m:any, conversationId:number, storedText:string) {
  await ensureVerifiedContactsSchema();
  const waId = String(m?.id || '').trim();
  if (!waId) throw new Error('WhatsApp message id is required');
  const text = verifiedMessageText(m);
  const mm = verifiedMedia(m);
  const msgRow:any = await one<any>('SELECT id FROM messages WHERE external_message_id=? LIMIT 1',[waId]).catch(()=>null);
  const receivedAt = m?.timestamp ? new Date(Number(m.timestamp)*1000) : new Date();
  const [ins]:any = await db().execute("INSERT IGNORE INTO whatsapp_verified_messages(contact_id,conversation_id,message_db_id,whatsapp_message_id,message_type,text_body,media_id,media_mime_type,state,raw_payload,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    [contact.id,conversationId||null,msgRow?.id||null,waId,String(m?.type||'text').slice(0,30),text||null,mm?.id||null,mm?.mimeType||null,'received',JSON.stringify(m),receivedAt]);
  await db().execute('UPDATE whatsapp_verified_contacts SET last_message_at=? WHERE id=?',[receivedAt,contact.id]).catch(()=>{});
  if(!Number(ins.affectedRows)) return { queued:false, duplicate:true };
  if(contact.authorization_status!=='verified'||!Number(contact.active)) {
    await db().execute("UPDATE whatsapp_verified_messages SET state='ignored',error=? WHERE whatsapp_message_id=?",['Contact is paused or not authorized',waId]).catch(()=>{});
    return { queued:false, paused:true, messageId:Number(ins.insertId) };
  }
  const hasMedia = !!mm;
  const likesStart = looksLikeVerifiedListingStart(text);
  const recent:any[] = await rows<any>("SELECT b.id,COUNT(m.id) messages,SUM(CASE WHEN LENGTH(TRIM(COALESCE(m.text_body,'')))>0 THEN 1 ELSE 0 END) with_text,SUM(CASE WHEN m.media_id IS NOT NULL THEN 1 ELSE 0 END) with_media FROM whatsapp_verified_batches b JOIN whatsapp_verified_messages m ON m.batch_id=b.id WHERE b.contact_id=? AND b.state='open' GROUP BY b.id ORDER BY b.id DESC LIMIT 3", [contact.id]).catch(() => []);
  let target:any = null;
  const latest = recent[0] || null;
  const textless = recent.find((b:any)=>Number(b.with_text)===0) || null;
  if (likesStart) target = textless || null;
  else if (hasMedia && !text) target = textless || latest || null;
  else if (hasMedia && latest && Number(latest.with_text)===0) target = latest;
  else target = latest || null;
  if (!target) {
    const due = new Date(Date.now() + 20000);
    const [nb]:any = await db().execute("INSERT INTO whatsapp_verified_batches(contact_id,state,due_at) VALUES(?,'open',?)", [contact.id, due]);
    target = { id: Number(nb.insertId) };
  }
  const dueAt = new Date(Date.now() + 20000);
  await db().execute("UPDATE whatsapp_verified_batches SET due_at=?,state='open' WHERE id=?",[dueAt,target.id]);
  await db().execute("UPDATE whatsapp_verified_messages SET batch_id=?,state='batched' WHERE whatsapp_message_id=?",[target.id,waId]);
  return { queued:true, batchId:Number(target.id), messageId:Number(ins.insertId), dueAt: dueAt.toISOString() };
}

async function materializeMessageMedia(msg:any) {
  if (!msg.media_id) return null;
  if (msg.stored_media_url) {
    try { const buf = await storedMediaBuffer(String(msg.stored_media_url)); if (buf?.length) return { buffer:buf, mimeType:msg.media_mime_type||'image/jpeg', url:msg.stored_media_url }; } catch {}
  }
  const dl:any = await downloadWhatsAppMedia(String(msg.media_id));
  const buf = Buffer.from(dl.data);
  const mime = String(dl.mimeType || msg.media_mime_type || 'image/jpeg');
  const sha = createHash('sha256').update(buf).digest('hex');
  const name = 'grp-vc-' + sha.slice(0,32) + (mime.startsWith('video/') ? '-v' : '');
  const url = await saveBlob(name, mime, buf);
  await db().execute('UPDATE whatsapp_verified_messages SET stored_media_url=?,media_mime_type=?,error=NULL WHERE id=?',[url,mime,msg.id]);
  return { buffer:buf, mimeType:mime, url };
}

export async function autoPublishVerifiedContactImport(importItemId:number, expectedContactId?:number) {
  const item:any = await one<any>("SELECT * FROM inventory_import_items WHERE id=? AND source='whatsapp_group' LIMIT 1",[Number(importItemId)]);
  if (!item) return {ok:false,skipped:'Import item not found'};
  if (item.review_status!=='pending') return {ok:false,skipped:'Import is not pending'};
  const contact:any = await one<any>('SELECT * FROM whatsapp_verified_contacts WHERE id=? LIMIT 1',[Number(expectedContactId||0)]);
  if (!contact) return {ok:false,skipped:'Verified contact not found'};
  if (contact.authorization_status!=='verified'||!Number(contact.active)) return {ok:false,skipped:'Verified contact is paused or not authorized'};
  if (String(contact.review_mode)!=='automatic'||!Number(contact.auto_website)) return {ok:false,skipped:'Manual review is required for this contact or automatic website publishing is off'};
  if (await isAutomationPaused().catch(()=>false)) return {ok:false,skipped:'AI automation is paused'};
  const raw:any = (()=>{try{return typeof item.raw_payload==='string'?JSON.parse(item.raw_payload):item.raw_payload||{}}catch{return {}}})();
  const p:any = (()=>{try{return typeof item.proposed_vehicle==='string'?JSON.parse(item.proposed_vehicle):item.proposed_vehicle||{}}catch{return {}}})();
  const cats = parseCategories(contact.category_permissions); const allowedCats = cats.length ? cats : VERIFIED_CONTACT_CONTACT_DEFAULT_CATEGORIES;
  if (!allowedCats.includes(String(p.category||''))) return {ok:false,skipped:'Vehicle category is not permitted for this contact'};
  const media:any = await one<any>('SELECT COUNT(*) n, SUM(url LIKE \'/media/%\') verified FROM inventory_import_media WHERE import_item_id=?',[Number(importItemId)]);
  const decision:any = decideTelegramAutoPublish({association_status:item.association_status,match_status:item.match_status,duplicate_risk:item.duplicate_risk,review_status:item.review_status,extraction_confidence:item.extraction_confidence,extraction_quality:p.extraction_quality||null,price_value:p.price_value??p.price_usd,price_usd:p.price_usd,price_currency:p.price_currency,brand:p.brand,model:p.model,model_year:p.model_year,mileage_km:p.mileage_km,mileage_unit:'km',category:p.category,availability:p.availability,text:raw.text||'',photo_count:Number(media?.verified||0)},0.65);
  if (!decision.eligible) return {ok:false,skipped:(decision.reasons||[]).join('; ')||'Review required',reasons:decision.reasons};
  const out:any = await reviewGroupImport(Number(importItemId),'approve',{category:p.category,brand:p.brand,model:p.model,trim_name:p.trim_name,model_year:p.model_year,mileage_km:decision.mileage_km??p.mileage_km,mileage_unit:'km',engine:p.engine,fuel_type:p.fuel_type,transmission:p.transmission,steering:p.steering,color:p.color,condition:p.condition,price_usd:decision.price_usd,description:publicDescription(p.description||raw.text||''),ai_enabled:true,reviewer:'verified-contact-auto'},{publishFacebook:!!Number(contact.auto_facebook),sellNow:true,automatic:true});
  return {ok:true,status:'auto_published',import_id:Number(importItemId),vehicleId:out.vehicleId,automation:out.automation||null,result:out};
}

const VERIFIED_CONTACT_CONTACT_DEFAULT_CATEGORIES = VERIFIED_CONTACT_CATEGORIES;

export async function processVerifiedContactBatch(batchId:number) {
  await ensureVerifiedContactsSchema();
  const b:any = await one<any>('SELECT * FROM whatsapp_verified_batches WHERE id=? LIMIT 1',[Number(batchId)]);
  if (!b) return {ok:false,skipped:'Batch not found'};
  const contact:any = await one<any>('SELECT * FROM whatsapp_verified_contacts WHERE id=? LIMIT 1',[b.contact_id]);
  if (!contact) throw new Error('Verified contact not found');
  const msgs:any[] = await rows<any>('SELECT * FROM whatsapp_verified_messages WHERE batch_id=? ORDER BY id', [batchId]);
  if (!msgs.length) throw new Error('Batch has no messages');
  try {
    const texts:string[] = []; const media:any[]=[]; let photoCount=0;
    for (const m of msgs) {
      if (m.text_body) texts.push(String(m.text_body));
      if (m.media_id) {
        const got = await materializeMessageMedia(m);
        if (!got) continue;
        if (String(got.mimeType).startsWith('image/')) { media.push({ url:got.url, mimeType:got.mimeType, sourceMessageKey:m.whatsapp_message_id }); photoCount++; }
      }
    }
    const text = texts.join('\n').trim();
    const payload:any = { source:'whatsapp_group', messageId:'vc:'+msgs[0].whatsapp_message_id, messageIds:msgs.map((x:any)=>'vc:'+x.whatsapp_message_id), groupName:contact.supplier_name||contact.contact_name||contact.phone, groupId:contact.phone, sender:contact.phone, senderPhone:contact.phone, senderName:contact.contact_name||null, text, receivedAt:msgs[0].received_at||msgs[0].created_at||new Date().toISOString(), photoCount, media };
    const res:any = await createGroupImport(payload);
    let importId = Number(res?.id||b.import_item_id||0)||null;
    if (importId) {
      await db().execute('UPDATE inventory_import_items SET verified_contact_id=? WHERE id=? AND (verified_contact_id IS NULL OR verified_contact_id=0)',[contact.id,importId]);
      await db().execute('UPDATE whatsapp_verified_messages SET import_item_id=? WHERE batch_id=?',[importId,batchId]);
    }
    let auto:any = null;
    if (importId && (res?.created || res?.merged || res?.deduplicated || res?.duplicateInProgress)) {
      if (res?.listing === false) auto = {skipped:'Message did not look like a vehicle listing'};
      else auto = await autoPublishVerifiedContactImport(Number(importId), Number(contact.id));
    }
    const state = importId ? 'completed' : 'ignored';
    await db().execute('UPDATE whatsapp_verified_batches SET state=?,import_item_id=?,auto_result=?,last_error=NULL WHERE id=?',[state,importId,JSON.stringify(auto||null),batchId]);
    await db().execute('UPDATE whatsapp_verified_messages SET state=?,import_item_id=? WHERE batch_id=?',[importId?'processed':'ignored',importId,batchId]);
    return {ok:true,batch:batchId,state,importId,auto,created:!!res?.created,merged:!!res?.merged};
  } catch(e:any) {
    const msg = String(e?.message||e).slice(0,1000);
    await db().execute('UPDATE whatsapp_verified_messages SET state=\'failed\',error=? WHERE batch_id=?',[msg.slice(0,500),batchId]).catch(()=>{});
    throw e;
  }
}

export async function processDueVerifiedContactBatches(limit = 5) {
  await ensureVerifiedContactsSchema();
  const n=Math.max(1,Math.min(20,Number(limit)||5));
  const due:any[] = await rows<any>("SELECT id,state,attempts FROM whatsapp_verified_batches WHERE due_at<=NOW() AND (state='open' OR (state='failed' AND attempts<3)) ORDER BY id LIMIT "+n).catch(()=>[]);
  const out:any[]=[];
  for (const b of due) {
    const [claim]:any = await db().execute("UPDATE whatsapp_verified_batches SET state='processing',attempts=attempts+1,last_error=NULL WHERE id=? AND state IN ('open','failed')", [b.id]);
    if (!claim.affectedRows) continue;
    try { out.push(await processVerifiedContactBatch(Number(b.id))); }
    catch(e:any) {
      const err=String(e?.message||e).slice(0,1000);
      const delay= Math.min(3600, 60 * Math.pow(2,Math.min(4,Number(b.attempts)||0)));
      await db().execute("UPDATE whatsapp_verified_batches SET state='failed',last_error=?,due_at=DATE_ADD(NOW(), INTERVAL "+delay+" SECOND) WHERE id=?",[err,b.id]).catch(()=>{});
      out.push({ok:false,batch:Number(b.id),error:err});
    }
  }
  return out;
}

export async function retryVerifiedContactBatch(batchId:number) {
  await ensureVerifiedContactsSchema();
  await db().execute("UPDATE whatsapp_verified_batches SET state='open',attempts=0,last_error=NULL,due_at=NOW() WHERE id=?",[Number(batchId)]);
  return {ok:true,batch:Number(batchId)};
}
export async function retryVerifiedContactFacebook(importItemId:number) {
  await ensureVerifiedContactsSchema();
  const i:any = await one<any>('SELECT approved_vehicle_id,vehicle_id,review_status FROM inventory_import_items WHERE id=? AND verified_contact_id IS NOT NULL LIMIT 1',[Number(importItemId)]);
  if (!i) return {ok:false,error:'Verified-contact import not found'};
  const vid = Number(i.approved_vehicle_id||i.vehicle_id||0);
  if (!vid) return {ok:false,error:'No vehicle is attached to this import'};
  return await publishVehicleToFacebook(vid,{manual:true});
}
