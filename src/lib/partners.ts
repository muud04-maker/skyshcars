/*
  Verified partner and country-contact memory.
  Customer-facing AI receives only active, customer-safe partner information. Private notes and
  contact details stay internal unless share_contact is explicitly enabled by the owner.
*/
import { db, one, rows } from './db';

export type PartnerInput = {
  id?: number;
  name?: string;
  company?: string;
  partner_type?: string;
  contact_person?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  country?: string;
  city?: string;
  service_countries?: string | string[];
  categories?: string | string[];
  brands?: string | string[];
  ports?: string | string[];
  languages?: string;
  customer_summary?: string;
  private_notes?: string;
  share_contact?: boolean;
  active?: boolean;
};

let ready:Promise<void>|null=null;
export function ensurePartnerSchema(){
  if(!ready)ready=(async()=>{
    await db().execute(`CREATE TABLE IF NOT EXISTS skycars_partners (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(191) NOT NULL,
      company VARCHAR(191) NULL,
      partner_type VARCHAR(60) NOT NULL DEFAULT 'supplier',
      contact_person VARCHAR(191) NULL,
      phone VARCHAR(60) NULL,
      whatsapp VARCHAR(60) NULL,
      email VARCHAR(191) NULL,
      country VARCHAR(120) NULL,
      city VARCHAR(120) NULL,
      service_countries TEXT NULL,
      categories TEXT NULL,
      brands TEXT NULL,
      ports TEXT NULL,
      languages VARCHAR(191) NULL,
      customer_summary TEXT NULL,
      private_notes TEXT NULL,
      share_contact BOOLEAN NOT NULL DEFAULT FALSE,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      verified_at DATETIME NULL,
      created_by VARCHAR(191) NULL,
      updated_by VARCHAR(191) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_partner_active(active,country),
      INDEX idx_partner_type(partner_type,active)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    // Keep legacy private suppliers discoverable for the owner to complete; no unknown
    // country or number is invented, and these imported rows remain internal-only.
    try{
      const legacy=await rows<any>('SELECT name_internal,notes,enabled FROM private_suppliers ORDER BY id LIMIT 200');
      for(const item of legacy){
        const name=clean(item?.name_internal,191);if(!name)continue;
        const exists=await one<any>('SELECT id FROM skycars_partners WHERE name=? AND partner_type=? LIMIT 1',[name,'supplier']);
        if(!exists)await db().execute(`INSERT INTO skycars_partners(name,company,partner_type,private_notes,share_contact,active,created_by,updated_by)
          VALUES(?,?,?,?,0,?,'legacy_supplier_import','legacy_supplier_import')`,[name,name,item?.notes?clean(item.notes,4000):null,Number(item?.enabled)===1?1:0]);
      }
    }catch{/* legacy supplier table may not exist on a fresh install */}
  })().catch(e=>{ready=null;throw e});
  return ready;
}

const clean=(v:unknown,max=500)=>String(v==null?'':v).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const listValue=(v:unknown)=>{
  if(Array.isArray(v))return v.map(x=>clean(x,100)).filter(Boolean).slice(0,80);
  const raw=clean(v,4000);
  if(!raw)return [];
  try{const parsed=JSON.parse(raw);if(Array.isArray(parsed))return parsed.map(x=>clean(x,100)).filter(Boolean).slice(0,80)}catch{}
  return raw.split(/[,\n;|]/).map(x=>clean(x,100)).filter(Boolean).slice(0,80);
};
const jsonList=(v:unknown)=>JSON.stringify(listValue(v));
const parseList=(v:unknown)=>listValue(v);

function normalizeRow(row:any){
  return {
    ...row,
    id:Number(row.id),
    active:Number(row.active)===1,
    share_contact:Number(row.share_contact)===1,
    service_countries_list:parseList(row.service_countries),
    categories_list:parseList(row.categories),
    brands_list:parseList(row.brands),
    ports_list:parseList(row.ports),
  };
}

export async function partnerList(q=''){
  await ensurePartnerSchema();
  const needle=clean(q,120);
  const query=needle?`WHERE name LIKE ? OR company LIKE ? OR contact_person LIKE ? OR phone LIKE ? OR whatsapp LIKE ?
    OR country LIKE ? OR service_countries LIKE ? OR categories LIKE ? OR brands LIKE ?`:'';
  const args=needle?Array(9).fill(`%${needle}%`):[];
  return (await rows<any>(`SELECT * FROM skycars_partners ${query}
    ORDER BY active DESC,country ASC,name ASC LIMIT 500`,args)).map(normalizeRow);
}

export async function partnerById(id:number){
  await ensurePartnerSchema();
  const row=await one<any>('SELECT * FROM skycars_partners WHERE id=? LIMIT 1',[Number(id)]);
  return row?normalizeRow(row):null;
}

export async function savePartner(input:PartnerInput,actor:string){
  await ensurePartnerSchema();
  const id=Number(input.id||0);
  const values=[
    clean(input.name,191),clean(input.company,191),clean(input.partner_type,60)||'supplier',
    clean(input.contact_person,191)||null,clean(input.phone,60)||null,clean(input.whatsapp,60)||null,
    clean(input.email,191)||null,clean(input.country,120)||null,clean(input.city,120)||null,
    jsonList(input.service_countries),jsonList(input.categories),jsonList(input.brands),jsonList(input.ports),
    clean(input.languages,191)||null,clean(input.customer_summary,4000)||null,clean(input.private_notes,4000)||null,
    input.share_contact?1:0,input.active===false?0:1,actor,
  ];
  if(!values[0])throw new Error('Partner name is required');
  if(id){
    await db().execute(`UPDATE skycars_partners SET name=?,company=?,partner_type=?,contact_person=?,phone=?,whatsapp=?,
      email=?,country=?,city=?,service_countries=?,categories=?,brands=?,ports=?,languages=?,customer_summary=?,
      private_notes=?,share_contact=?,active=?,verified_at=NOW(),updated_by=? WHERE id=?`,[...values.slice(0,-1),actor,id]);
    return {ok:true,id};
  }
  const [r]:any=await db().execute(`INSERT INTO skycars_partners(name,company,partner_type,contact_person,phone,whatsapp,
    email,country,city,service_countries,categories,brands,ports,languages,customer_summary,private_notes,
    share_contact,active,created_by,verified_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),?)`,
    [...values.slice(0,-1),actor,actor]);
  return {ok:true,id:Number(r.insertId)};
}

export async function deactivatePartner(id:number,actor:string){
  await ensurePartnerSchema();
  await db().execute('UPDATE skycars_partners SET active=0,updated_by=? WHERE id=?',[clean(actor,191),Number(id)]);
  return {ok:true};
}

function words(value:unknown){
  return clean(value,4000).toLowerCase().split(/[^a-z0-9\u0600-\u06ff]+/i).filter(x=>x.length>=3);
}

/** Relevant active partner information, with private fields removed before reaching customer AI. */
export async function partnerContextForSales(query:string){
  await ensurePartnerSchema();
  const all=(await rows<any>('SELECT * FROM skycars_partners WHERE active=1 ORDER BY country,name LIMIT 300')).map(normalizeRow)
    .filter((row:any)=>!!row.customer_summary||row.share_contact);
  if(!all.length)return '';
  const q=clean(query,500).toLowerCase();
  const qWords=new Set(words(q));
  const scored=all.map(row=>{
    const hay=[row.name,row.company,row.partner_type,row.country,row.city,row.service_countries_list.join(' '),
      row.categories_list.join(' '),row.brands_list.join(' '),row.ports_list.join(' '),row.customer_summary].join(' ').toLowerCase();
    let score=0;
    for(const word of qWords)if(hay.includes(word))score++;
    for(const country of row.service_countries_list)if(q.includes(String(country).toLowerCase()))score+=4;
    return {row,score};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,6);
  if(!scored.length)return '';
  const safe=scored.map(({row})=>({
    name:row.name,
    company:row.company||null,
    type:row.partner_type,
    country:row.country||null,
    serviceCountries:row.service_countries_list,
    categories:row.categories_list,
    brands:row.brands_list,
    ports:row.ports_list,
    languages:row.languages||null,
    publicSummary:row.customer_summary||null,
    contact:row.share_contact?{phone:row.phone||null,whatsapp:row.whatsapp||null,email:row.email||null}:null,
  }));
  return ` VERIFIED PARTNER DIRECTORY (use only matching facts; never reveal private contacts, internal notes, supplier prices or identities not marked public): ${JSON.stringify(safe)}. If contact is null, say the Sky Cars team can arrange the introduction; do not invent a number.`;
}

const SHIPPING_COUNTRY_ALIASES: Record<string,string[]> = {
  'democratic republic of the congo': ['democratic republic of the congo','democratic republic of congo','dr congo','dr. congo','drc','congo kinshasa','congo-kinshasa'],
  'republic of the congo': ['republic of the congo','republic of congo','congo brazzaville','congo-brazzaville','brazzaville'],
  'sierra leone': ['sierra leone'], 'ghana': ['ghana'], 'cameroon': ['cameroon'], 'gabon': ['gabon'], 'nigeria': ['nigeria'],
};
function shippingCountryHit(q: string, country: unknown) {
  const c = String(country || '').trim().toLowerCase(); if (!c) return false;
  if (q.includes(c)) return true;
  const aliases = SHIPPING_COUNTRY_ALIASES[c] || [];
  return aliases.some(a => new RegExp('(?:^|[^a-z])' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[^a-z]|$)','i').test(q));
}

/**
 * Owner-provided shipping partner selection — city first, then country.
 * Returns a prompt note that names at most ONE partner, or asks the city when a country has several contacts.
 */
export async function shippingPartnerContextForSales(query: string, opts: { category?: string | null } = {}) {
  await ensurePartnerSchema();
  const all = (await rows<any>("SELECT * FROM skycars_partners WHERE active=1 AND partner_type='shipping' ORDER BY country,name LIMIT 300")).map(normalizeRow)
    .filter((p:any)=>p.share_contact && p.phone);
  if (!all.length) return '';
  const q = clean(query, 4000).toLowerCase();
  const byCity = all.filter((p:any)=>p.city && q.includes(String(p.city).toLowerCase()));
  const byCountry = all.filter((p:any)=>shippingCountryHit(q, p.country));
  const pool = byCity.length ? byCity : byCountry;
  if (!pool.length) {
    if (/\bcongo\b/i.test(q)) return " SHIPPING PARTNER SELECTION: the customer said Congo, which can be the Republic of the Congo (Brazzaville) or the Democratic Republic of the Congo (Kinshasa). Ask ONE short question which country/city they mean before naming any partner.";
    return '';
  }
  // Capability: all current owner-provided contacts cover both cars and motorcycles. Prefer a category match if categories are recorded.
  let candidates = pool;
  const cat = opts.category === 'motorcycle' || opts.category === 'car' ? opts.category : null;
  if (cat) { const withCat = candidates.filter((p:any)=>p.categories_list.includes(cat)); if (withCat.length) candidates = withCat; }
  if (candidates.length > 1) {
    const cities = [...new Set(candidates.map((p:any)=>p.city).filter(Boolean))];
    if (byCity.length) {
      // Several contacts for the same city is unexpected: prefer the owner-verified one (all are owner-provided).
      candidates = candidates.slice(0, 1);
    } else if (cities.length > 1) {
      const where = String(candidates[0].country || '');
      return " SHIPPING PARTNER SELECTION: the customer is in " + where + ", but this country has several owner-provided contacts (" + cities.join(' / ') + "). Do not name a partner yet: ask ONE short question which city they are in, then use that city's contact.";
    } else {
      candidates = candidates.slice(0, 1);
    }
  }
  const p = candidates[0];
  if (!p || !p.phone) return '';
  const contact = p.contact_person || p.name;
  const place = [p.city, p.country].filter(Boolean).join(', ');
  return ' VERIFIED SHIPPING PARTNER FOR THIS CUSTOMER\'S LOCATION — recommend ONLY this one contact: ' + JSON.stringify({ name: p.name, contact: contact, city: p.city || null, country: p.country || null, phone: p.phone, address: p.customer_summary || null, coverage: p.service_countries_list, categories: p.categories_list }) +
    '. Reply guidance: tell the customer they can contact ' + contact + ' on ' + p.phone + ' for shipping to ' + place + (p.customer_summary ? ' using this verified address/summary: ' + p.customer_summary : '') + ' and should confirm the shipping cost and arrangements directly with them. Never name a different partner, never guarantee the partner\'s price, services, legitimacy or delivery dates.';
}
