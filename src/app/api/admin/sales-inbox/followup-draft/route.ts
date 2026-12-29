import axios from 'axios';
import { adminDenied } from '../../../../../lib/admin-guard';
import { db, one, rows } from '../../../../../lib/db';
export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await adminDenied(); if (denied) return denied;
  await db().execute(`CREATE TABLE IF NOT EXISTS sales_followup_drafts(conversation_id BIGINT UNSIGNED PRIMARY KEY, draft TEXT NOT NULL, language VARCHAR(16) NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)`);
  const drafts = await rows<any>(`SELECT f.conversation_id, f.draft, f.language, f.updated_at, cu.full_name, cu.phone, cu.country, co.mode, s.slots, s.needs_staff, q.score priority_score, q.label priority_label
    FROM sales_followup_drafts f JOIN conversations co ON co.id=f.conversation_id LEFT JOIN customers cu ON cu.id=co.customer_id
    LEFT JOIN conversation_state s ON s.conversation_id=f.conversation_id LEFT JOIN customer_qualifications q ON q.customer_id=co.customer_id
    ORDER BY f.updated_at DESC LIMIT 200`).catch(() => []);
  return Response.json({ ok: true, count: drafts.length, drafts });
}

export async function DELETE(req: Request) {
  const denied = await adminDenied(); if (denied) return denied;
  const b = await req.json().catch(() => ({})); const id = Number(b.conversation_id || 0);
  if (!id) return Response.json({ error: 'conversation_id is required' }, { status: 400 });
  await db().execute('DELETE FROM sales_followup_drafts WHERE conversation_id=?', [id]).catch(() => null);
  return Response.json({ ok: true, removed: id });
}

const LANGS: Record<string, string> = { en: 'English', fr: 'French', ar: 'Arabic', so: 'Somali', sw: 'Swahili', zh: 'Chinese', pt: 'Portuguese', es: 'Spanish' };
function parseSlots(v: any) { try { return typeof v === 'string' ? JSON.parse(v) : (v || {}); } catch { return {}; } }

export async function POST(req: Request) {
  const denied = await adminDenied(); if (denied) return denied;
  const b = await req.json().catch(() => ({})); const id = Number(b.conversation_id || b.conversationId || 0);
  if (!id) return Response.json({ error: 'conversation_id is required' }, { status: 400 });
  const c: any = await one<any>(`SELECT co.id,co.external_user_id,co.mode,cu.full_name,cu.phone,cu.country,cu.preferred_language,cu.notes FROM conversations co LEFT JOIN customers cu ON cu.id=co.customer_id WHERE co.id=?`,[id]);
  if (!c) return Response.json({ error: 'Conversation not found' }, { status: 404 });
  const state: any = await one<any>('SELECT slots,current_vehicle_id FROM conversation_state WHERE conversation_id=? LIMIT 1',[id]).catch(()=>null);
  const slots = parseSlots(state?.slots);
  const lang = String(c.preferred_language || slots.detected_language || 'en').toLowerCase();
  let vehicle: any = null;
  if (state?.current_vehicle_id) vehicle = await one<any>('SELECT id,stock_no,brand,model,trim_name,model_year,mileage_km,engine,transmission,fuel_type,color,price_usd,status FROM vehicles WHERE id=? LIMIT 1',[Number(state.current_vehicle_id)]).catch(()=>null);
  const hist = (await rows<any>('SELECT sender,direction,message_type,body,created_at FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 16',[id]).catch(()=>[])).reverse();
  const payload = {
    customer: { name: c.full_name, phone: c.phone, country: c.country, preferred_language: c.preferred_language, notes: c.notes },
    write_in_language: LANGS[lang] || lang || 'English', detected_language: lang, saved_slots: slots, current_vehicle: vehicle,
    recent_messages: hist.filter((m:any)=>m.message_type === 'text' || m.message_type === 'image').map((m:any)=>({ sender: m.sender, at: m.created_at, text: String(m.body || '').slice(0, 700) })),
  };
  const fallback = () => {
    const name = c.full_name ? (' ' + String(c.full_name).split(' ')[0]) : '';
    const v = vehicle && Number(vehicle.price_usd) > 0 ? ` about the ${vehicle.model_year || ''} ${vehicle.brand || ''} ${vehicle.model || ''} (stock ${vehicle.stock_no || vehicle.id}) at $${Number(vehicle.price_usd).toLocaleString('en-US')}` : '';
    return `Hello${name}, Sky Cars here following up${v}. Do you have any questions, or would you like help with the next step?`;
  };
  let draft = '';
  if (process.env.DEEPSEEK_API_KEY) {
    try {
      const r = await axios.post('https://api.deepseek.com/chat/completions', {
        model: process.env.DEEPSEEK_MODEL || 'deepseek-flash', thinking: { type: 'disabled' }, temperature: 0.25, max_tokens: 350,
        messages: [
          { role: 'system', content: 'You draft ONE short WhatsApp follow-up message for a Sky Cars sales administrator. Use ONLY the verified facts in the JSON. Write in write_in_language (the customer language). Address the customer by name if present. Mention at most one vehicle only if its exact stock number and verified price are present. Do not invent a discount, new shipping price, availability, condition history, guarantee or timeline. Do not use hashtags or markdown. Keep it under 80 words, warm and natural, with ONE clear next-step question. Do not say you are an AI. Return only the message text.' },
          { role: 'user', content: JSON.stringify(payload) },
        ],
      }, { headers: { Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`, 'Content-Type': 'application/json' }, timeout: 25000 });
      draft = String(r.data?.choices?.[0]?.message?.content || '').trim();
    } catch (e) { console.error('FOLLOWUP_DRAFT', e); }
  }
  if (!draft) draft = fallback();
  await db().execute(`CREATE TABLE IF NOT EXISTS sales_followup_drafts(conversation_id BIGINT UNSIGNED PRIMARY KEY, draft TEXT NOT NULL, language VARCHAR(16) NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)`).catch(() => null);
  await db().execute(`INSERT INTO sales_followup_drafts(conversation_id,draft,language,updated_at) VALUES(?,?,?,NOW()) ON DUPLICATE KEY UPDATE draft=VALUES(draft),language=VALUES(language),updated_at=NOW()`, [id, String(draft).slice(0, 6000), lang]).catch(() => null);
  return Response.json({ draft, language: lang, language_name: LANGS[lang] || lang });
}
