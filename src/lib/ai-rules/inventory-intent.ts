/*
  Inventory questions (pure + testable).

  "Do you have cars?", "Gaari ma haysa?", "What cars do you have?", "Any Toyota?",
  "Do you have motorcycles?", "SUV?", "cars under $7000" must be answered from the AI Catalog -
  never with the "Let me confirm that for you." hold. Counts and cars always come from the rows the
  caller passes in (AI-enabled + Available, following the catalog mode); nothing is invented here.
*/

export type InvKind = 'exists' | 'list' | 'brand' | 'category' | 'budget' | 'filter';
import { vehicleDisplayTitle } from '../display-title';
import { stripSpecFields, isListingPaste } from './match';

export type InventoryIntent = {
  kind: InvKind; brand?: string; brands?: string[]; category?: string; bodyType?: string;
  minPrice?: number; maxPrice?: number; minYear?: number; maxYear?: number; minCc?: number; maxCc?: number; maxMileage?: number; transmission?: string; fuel?: string; steering?: 'LHD' | 'RHD'; color?: string;
};
export type InvCar = { brand?: any; model?: any; trim_name?: any; category?: any; price_usd?: any; transmission?: any; fuel_type?: any; model_year?: any; created_at?: any; [k: string]: any };

export const COMMON_BRANDS = [
  'Toyota', 'Honda', 'Nissan', 'Mazda', 'Suzuki', 'Mitsubishi', 'Hyundai', 'Kia', 'Isuzu', 'Ford',
  'BMW', 'Mercedes', 'Lexus', 'Volkswagen', 'Audi', 'Volvo', 'Chevrolet', 'Peugeot', 'Renault',
  'BYD', 'Chery', 'Geely', 'Haval', 'Changan', 'JAC', 'Dongfeng', 'Foton', 'Sinotruk', 'Howo',
  'Shacman', 'Yamaha', 'Kawasaki', 'Bajaj', 'TVS', 'Land Rover', 'Subaru', 'Skoda',
  'SANY', 'XCMG', 'Komatsu', 'Hitachi', 'Caterpillar', 'CAT', 'LiuGong', 'Liugong', 'Shantui',
  'Zoomlion', 'Bobcat', 'Kobelco', 'Doosan', 'JCB', 'Lonking', 'LongGong', 'Sunward',
];

// NB: \b does not work for Arabic/CJK script, so non-Latin alternatives are matched without it.
const WANT_VEHICLE = /(?:\b(?:cars?|vehicles?|automobiles?|inventory|stock|gaari|gaadiid|baabuur\w*)\b)|(?:\u0633\u064a\u0627\u0631\u0627\u062a|\u0645\u0631\u0643\u0628\u0627\u062a|\u8f66|\u6c7d\u8f66)/i;
const WANT_MOTO = /(?:\b(?:motorcycles?|motorbikes?|bikes?|moto|baaskiil)\b)|(?:\u062f\u0631\u0627\u062c\u0627\u062a|\u6469\u6258\u8f66)/i;
const WANT_MACHINERY = /\b(?:machinery|heavy machinery|construction equipment|excavators?|earth ?movers?|wheel loaders?|backhoes?|bulldozers?|dozers?|cranes?|forklifts?|graders?|rollers?|compactors?|drillers?)\b/i;
const EXISTENCE = /(?:\b(?:do you (?:have|sell|got)|have you got|any|is there|are there|ma haysa|ma haysaan|ma jiraa)\b)|(?:\u0647\u0644 \u0644\u062f\u064a\u0643|\u6709\u6ca1\u6709|\u6709\u5417|\u6709\u8f66\u5417)/i;
const LISTING = /(?:\b(?:what|which|show|list|tell me|maxaad)\b)|(?:\u0645\u0627\u0630\u0627|\u4ec0\u4e48)/i;
const NOT_INVENTORY = /\b(ship|shipping|deliver|delivery|freight|port|destination|track|tracking|quote|document|invoice|customs)\b/i;
const BODY_TYPES: [RegExp, string][] = [
  [/\b(suvs?)\b/i, 'suv'], [/\b(sedans?|saloon)\b/i, 'sedan'], [/\b(pick[\s-]?ups?|bakkie|double cab|single cab)\b/i, 'pickup'],
  [/\b(vans?)\b/i, 'van'], [/\b(buses|bus)\b/i, 'bus'], [/\b(trucks?)\b/i, 'truck'],
  [/\b(excavators?)\b/i, 'excavator'], [/\b(wheel loaders?|loaders?)\b/i, 'wheel loader'],
  [/\b(backhoes?)\b/i, 'backhoe'], [/\b(bulldozers?|dozers?)\b/i, 'bulldozer'],
  [/\b(cranes?)\b/i, 'crane'], [/\b(forklifts?)\b/i, 'forklift'], [/\b(graders?)\b/i, 'grader'],
  [/\b(rollers?|compactors?)\b/i, 'roller'], [/\b(drillers?)\b/i, 'driller'],
];
const TRANSMISSION = /\b(automatic|manual)\b/i;
const FUEL = /\b(petrol|diesel|hybrid|electric|ev|gasoline)\b/i;
const PRICE = /(?:\b(?:under|below|less than|max|maximum|up to|around|budget(?:\s+of)?)\b[^\d]{0,8})(\d[\d,\.]*)\s*(k\b)?|(\d[\d,\.]*)\s*(k\b)?\s*(?:max|maximum|budget)/i;
const RANGE = /\b(?:between\s+|from\s+)?\$?(\d[\d,.]*)\s*(k\b)?\s*(?:-|–|—|\bto\b|\band\b)\s*\$?(\d[\d,.]*)\s*(k\b)?\b/i;
// Dec 21 live failures: "$2000", "1800us", "for 2k" and "10 000" were not read as a budget.
const CURRENCY = /(?:\$\s*|(?:usd|us\$|dollars?)\s*)(\d[\d,]*(?:\.\d+)?)\s*(k\b)?|(\d[\d,]*(?:\.\d+)?)\s*(k\b)?\s*(?:usd|us\$|dollars?|us\b)|(?:^|[\s(])(\d[\d,]*(?:\.\d+)?)\s*(k\b)(?=\s|$|[.,!?])/i;
export function budgetRange(text: string){
  // Space / NBSP-grouped thousands ("10 000") become "10,000" before the numeric parsing.
  // Dec 22: a pasted listing's "Price: $11,606" field is the unit's price, never the customer's budget.
  let t = stripSpecFields(String(text || ''));
  for (let i = 0; i < 3; i++) t = t.replace(/(\d)[ \u00a0\u202f](?=\d{3}(?:\D|$))/g, '$1,');
  const r = RANGE.exec(t);
  if (r) {
    const a = Number(String(r[1] || '').replace(/,/g, '')) * (r[2] ? 1000 : 1);
    const b = Number(String(r[3] || '').replace(/,/g, '')) * (r[4] ? 1000 : 1);
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      if (!(lo >= 1980 && hi <= 2035)) return { minPrice: lo, maxPrice: hi };
    }
  }
  const p = PRICE.exec(t);
  if (p) {
    const maxPrice = Number(String(p[1] || p[3] || '').replace(/,/g, '')) * ((p[2] || p[4]) ? 1000 : 1);
    if (Number.isFinite(maxPrice) && maxPrice > 0) return { minPrice: undefined, maxPrice };
  }
  const c = CURRENCY.exec(t);
  if (c) {
    const maxPrice = Number(String(c[1] || c[3] || c[5] || '').replace(/,/g, '')) * ((c[2] || c[4] || c[6]) ? 1000 : 1);
    if (Number.isFinite(maxPrice) && maxPrice > 0) return { minPrice: undefined, maxPrice };
  }
  return null;
}

function findBrands(t: string, known: string[]) {
  const names = Array.from(new Set([...known, ...COMMON_BRANDS].map(x => String(x || '').trim()).filter(x => x.length >= 2))).sort((a, b) => b.length - a.length);
  const out: string[] = [];
  for (const raw of names) {
    const words = raw.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (!words.length) continue;
    const pat = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^a-z0-9]*');
    if (new RegExp(`(?:^|[^a-z0-9])${pat}(?:[^a-z0-9]|$)`, 'i').test(t)) out.push(raw);
  }
  return out;
}
function findBrand(t: string, known: string[]) { return findBrands(t, known)[0] || null; }
function brandLabel(brands: string[]) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // A dirty `brand` cell can contain another brand name ("Kawasaki Z1000" + "Kawasaki"). Show the
  // specific one only instead of the nonsense label "Kawasaki Z1000 and Kawasaki".
  const concise = brands.filter((b) => !brands.some((o) => o !== b && ` ${norm(o)} `.includes(` ${norm(b)} `)));
  const use = concise.length ? concise : brands;
  if (use.length <= 1) return use[0] || '';
  return use.slice(0, -1).join(', ') + ' and ' + use[use.length - 1];
}
function parseYearRange(text: string) {
  const t = String(text || '');
  const Y = '(19[89]\\d|20[0-3]\\d)';
  let m = new RegExp('\\b(?:between\\s+|from\\s+)?' + Y + '\\s*(?:-|–|—|\\bto\\b|\\band\\b)\\s*' + Y + '\\b', 'i').exec(t);
  if (m) return { minYear: Math.min(Number(m[1]), Number(m[2])), maxYear: Math.max(Number(m[1]), Number(m[2])) };
  m = new RegExp('\\b(?:after|newer than|later than|above|over)\\s+' + Y + '\\b', 'i').exec(t);
  if (m) return { minYear: Number(m[1]) + 1 };
  m = new RegExp('\\b(?:before|older than|earlier than|below|under)\\s+' + Y + '\\b', 'i').exec(t);
  if (m) return { maxYear: Number(m[1]) - 1 };
  m = new RegExp('\\b' + Y + '\\s*(?:\\+|or newer|and newer|onwards|onward)(?=\\s|[.,;!?]|$)', 'i').exec(t);
  if (m) return { minYear: Number(m[1]) };
  const ys = [...new Set([...t.matchAll(new RegExp('\\b' + Y + '\\b', 'g'))].map(x => Number(x[1])))];
  if (ys.length) return { minYear: Math.min(...ys), maxYear: Math.max(...ys) };
  return {};
}

const COLORS = ['black', 'white', 'silver', 'grey', 'gray', 'red', 'blue', 'green', 'brown', 'gold', 'yellow', 'orange', 'purple', 'beige'];

/** Engine displacement ("300cc") -> a small ±15% window, because listings rarely write exactly '300cc'. */
export function ccRange(text: string) {
  const t = String(text || '');
  const m = /\b(\d{2,4})\s*cc\b/i.exec(t);
  if (m) { const cc = Number(m[1]); if (cc >= 50 && cc <= 2000) return { minCc: Math.round(cc * 0.85), maxCc: Math.round(cc * 1.15) }; }
  return {};
}
/** "not left hand drive"/"RHD" means right-hand drive; "LHD" means left-hand drive. */
export function steeringHint(text: string): 'LHD' | 'RHD' | null {
  const t = String(text || '');
  if (/\b(?:not\s+(?:a\s+)?left[\s-]?hand[\s-]?drive|not\s+lhd|non[\s-]?lhd|right[\s-]?hand[\s-]?drive|rhd)\b/i.test(t)) return 'RHD';
  if (/\b(?:left[\s-]?hand[\s-]?drive|lhd)\b/i.test(t)) return 'LHD';
  return null;
}
function transmissionHint(text: string): string | null {
  const m = /\b(automatic|manual)\b/i.exec(String(text || ''));
  return m ? m[1].toLowerCase() : null;
}
function fuelHint(text: string): string | null {
  const m = /\b(diesel|hybrid|electric|petrol|gasoline|gas|ev)\b/i.exec(String(text || ''));
  if (!m) return null; const f = m[1].toLowerCase();
  return f === 'gasoline' || f === 'gas' ? 'petrol' : f === 'ev' ? 'electric' : f;
}
function mileageHint(text: string): number | null {
  const m = /(?:under|below|less than|max|maximum|up to|around)\s*(\d[\d,.]*)\s*(k\b)?\s*(?:km|kms|kilometers?|kilometres?|miles?)\b/i.exec(String(text || ''));
  if (m) return Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1);
  const m2 = /(\d[\d,.]*)\s*(k\b)?\s*(?:km|kms|kilometers?|kilometres?|miles?)\s*(?:max|maximum|or (?:less|under))\b/i.exec(String(text || ''));
  if (m2) return Number(m2[1].replace(/,/g, '')) * (m2[2] ? 1000 : 1);
  return null;
}
function colorHint(text: string): string | undefined {
  const w = COLORS.find(c => new RegExp('\\b' + c + '\\b', 'i').test(String(text || '')));
  return w === 'gray' ? 'grey' : w;
}

/** Which inventory question is this (or null when it is not an inventory question at all)? */
export function inventoryIntent(text: string, knownBrands: string[] = []): InventoryIntent | null {
  const t = stripSpecFields(String(text || '').trim()).trim();
  if (!t) return null;
  if (NOT_INVENTORY.test(t)) return null; // shipping / tracking / documents keep their own path
  const brandsFound = findBrands(t, knownBrands);
  const brand = brandsFound.length ? brandLabel(brandsFound) : null;
  const moto = WANT_MOTO.test(t);
  const machinery = WANT_MACHINERY.test(t);
  const wantsVehicle = moto || machinery || WANT_VEHICLE.test(t);
  const body = BODY_TYPES.find(([re]) => re.test(t));
  const budget = budgetRange(t);
  const maxPrice = budget?.maxPrice;
  const minPrice = budget?.minPrice;
  const years0: any = parseYearRange(t);
  const yVals = [years0.minYear, years0.maxYear].filter((n: any) => n != null);
  const years: any = budget && yVals.some((y: any) => y === budget.minPrice || y === budget.maxPrice) ? {} : { ...years0 };
  const isCarWord = /\bcars?\b/i.test(t);
  const extra: any = {
    ...(maxPrice && Number.isFinite(maxPrice) ? { maxPrice, minPrice } : {}),
    ...(moto ? { category: 'motorcycle' } : machinery ? { category: 'machinery' } : isCarWord ? { category: 'car' } : {}),
    ...(body ? { bodyType: body[1] } : {}),
    // A cc in a pasted product title describes that unit; it is not a filter for the search.
    ...(isListingPaste(String(text || '')) ? {} : ccRange(t)),
    ...(steeringHint(t) ? { steering: steeringHint(t) } : {}),
    ...(transmissionHint(t) ? { transmission: transmissionHint(t) } : {}),
    ...(fuelHint(t) ? { fuel: fuelHint(t) } : {}),
    ...(mileageHint(t) != null ? { maxMileage: mileageHint(t) as number } : {}),
    ...(colorHint(t) ? { color: colorHint(t) } : {}),
    ...years,
  };
  if (brandsFound.length) return { kind: 'brand', brand: brand || brandsFound[0], brands: brandsFound, ...extra };
  if (maxPrice && Number.isFinite(maxPrice)) return { kind: 'budget', ...extra };
  if (body) return { kind: 'category', ...extra };
  if (moto) return { kind: 'category', ...extra };
  if (machinery) return { kind: 'category', ...extra };
  if (wantsVehicle) return { kind: EXISTENCE.test(t) && !LISTING.test(t) ? 'exists' : 'list', ...extra };
  if (extra.transmission || extra.fuel || extra.steering || extra.minCc != null || extra.maxMileage != null || extra.color) return { kind: 'filter', ...extra };
  return null;
}

const has = (v: any, needle?: string) => !!needle && String(v || '').toLowerCase().includes(needle.toLowerCase());
const AUTO_TX = /\b(automatic|auto|cvt|dct|amt|dual-clutch|dualogic|tiptronic)\b/i;
function transmissionMatches(value: any, want: string) { const v = String(value || ''); if (!v.trim()) return false; return want === 'manual' ? /\bmanual\b/i.test(v) : AUTO_TX.test(v); }
function fuelMatches(value: any, want: string) { const v = String(value || '').toLowerCase(); if (!v.trim()) return false; if (want === 'petrol') return /petrol|gasoline/.test(v); if (want === 'electric') return /electric|\bev\b/.test(v); return v.includes(want); }
export function engineCc(c: any): number | null { const m = /(\d{2,4})\s*cc/i.exec(String(c.engine || '') + ' ' + String(c.trim_name || '') + ' ' + String(c.model || '')); if (m) return Number(m[1]); const l = /(\d+\.\d+)\s*(?:l\b|litre|liter)/i.exec(String(c.engine || '')); return l ? Math.round(Number(l[1]) * 1000) : null; }

/** Filter the AI-catalog rows for this intent (newest first). Never adds rows that were not passed in. */
export function filterInventory(cars: InvCar[], intent: InventoryIntent): InvCar[] {
  const out = (cars || []).filter((c) => {
    if (intent.brands && intent.brands.length) { if (!intent.brands.some(b => has(c.brand, b))) return false; }
    else if (intent.brand && !has(c.brand, intent.brand)) return false;
    if (intent.category === 'motorcycle' && String(c.category || '') !== 'motorcycle') return false;
    if (intent.category === 'machinery' && String(c.category || '') !== 'machinery') return false;
    if (intent.category === 'car' && String(c.category || '') !== 'car') return false;
    if (intent.bodyType && !matchesBodyType(c, intent.bodyType)) return false;
    if (intent.maxPrice != null && !(Number(c.price_usd) > 0 && Number(c.price_usd) <= intent.maxPrice)) return false;
    if (intent.minPrice != null && !(Number(c.price_usd) >= intent.minPrice)) return false;
    if ((intent.minYear != null || intent.maxYear != null) && !(Number(c.model_year) > 0)) return false;
    if (intent.minYear != null && Number(c.model_year) < intent.minYear) return false;
    if (intent.maxYear != null && Number(c.model_year) > intent.maxYear) return false;
    if (intent.transmission && !transmissionMatches(c.transmission, intent.transmission)) return false;
    if (intent.fuel && !fuelMatches(c.fuel_type, intent.fuel)) return false;
    if (intent.steering && String(c.steering || '').toUpperCase() !== intent.steering) return false;
    if (intent.minCc != null || intent.maxCc != null) { const cc = engineCc(c); if (cc == null) return false; if (intent.minCc != null && cc < intent.minCc) return false; if (intent.maxCc != null && cc > intent.maxCc) return false; }
    if (intent.maxMileage != null && !(Number(c.mileage_km) > 0 && Number(c.mileage_km) <= intent.maxMileage)) return false;
    if (intent.color && !has(c.color, intent.color)) return false;
    return true;
  });
  const time = (v: any) => { const x = v?.created_at ? Date.parse(String(v.created_at).replace(' ', 'T')) : 0; return Number.isFinite(x) ? x : 0; };
  return out.sort((a, b) => (time(b) - time(a)) || (Number(b.model_year || 0) - Number(a.model_year || 0)));
}

/** Display title without repeated brand/model ("2018 Yamaha MT-09 Yamaha MT-09" -> "2018 Yamaha MT-09"). */
export function carTitle(c: InvCar) {
  return vehicleDisplayTitle(c);
}

/*
  Body type from the record. Supplier data rarely has a body-type column, so pickups are also
  recognised by well-known pickup model names ("Fengjun 7", "Hilux", "Poer"...).
*/
const PICKUP_MODELS = /\b(pick[\s-]?ups?|hilux|navara|ranger|d-?max|fengjun|poer|wingle|tunland|t60|yuhu|warrior|triton|l200|amarok|bt-?50|kaicene|landtrek|cannon|frontier|np300|rich\s?6|tacoma|tundra|f-?150|baodian)\b/i;
export function matchesBodyType(c: InvCar, bodyType: string) {
  const hay = `${c.trim_name || ''} ${c.model || ''} ${c.body_type || ''} ${c.title || ''} ${c.description || ''}`.toLowerCase();
  if (bodyType === 'pickup') return PICKUP_MODELS.test(hay);
  return hay.includes(bodyType);
}
const money = (v: any) => (v?.price_usd ? '$' + Number(v.price_usd).toLocaleString('en-US') : '');

const T = {
  zero: {
    en: "We don't have any vehicles enabled in our sales inventory right now. Let me check with our team.",
    so: 'Hadda gaari ku jira inventory-ga iibka ma jiro. Kooxdayada ayaan ka hubinayaa.',
    ar: '\u0644\u0627 \u064a\u0648\u062c\u062f \u0644\u062f\u064a\u0646\u0627 \u0623\u064a \u0633\u064a\u0627\u0631\u0627\u062a \u0645\u0641\u0639\u0651\u0644\u0629 \u0641\u064a \u0627\u0644\u0645\u062e\u0632\u0648\u0646 \u0627\u0644\u0622\u0646. \u0633\u0623\u062a\u0623\u0643\u062f \u0645\u0639 \u0641\u0631\u064a\u0642\u0646\u0627.',
    zh: '\u76ee\u524d\u6211\u4eec\u7684\u9500\u552e\u5e93\u5b58\u91cc\u6ca1\u6709\u53ef\u552e\u8f66\u8f86\u3002\u6211\u548c\u56e2\u961f\u786e\u8ba4\u4e00\u4e0b\u3002',
  },
  exists: {
    en: (n: number, noun: string) => `Yes, we have ${n} ${noun} available. Are you looking for a specific brand or budget?`,
    so: (n: number, noun: string) => `Haa, waxaan haynaa ${n} ${noun} oo diyaar ah. Nooc ama miisaaniyad gaar ah ma raadineysaa?`,
    ar: (n: number, noun: string) => `\u0646\u0639\u0645\u060c \u0644\u062f\u064a\u0646\u0627 ${n} ${noun} \u0645\u062a\u0648\u0641\u0631\u0629 \u0627\u0644\u0622\u0646. \u0647\u0644 \u062a\u0628\u062d\u062b \u0639\u0646 \u0645\u0627\u0631\u0643\u0629 \u0623\u0648 \u0645\u064a\u0632\u0627\u0646\u064a\u0629 \u0645\u0639\u064a\u0646\u0629\u061f`,
    zh: (n: number, noun: string) => `\u662f\u7684\uff0c\u6211\u4eec\u73b0\u5728\u6709 ${n} ${noun} \u53ef\u4f9b\u9009\u62e9\u3002\u60a8\u6709\u504f\u597d\u7684\u54c1\u724c\u6216\u9884\u7b97\u5417\uff1f`,
  },
  brandYes: {
    en: (n: number, brand: string, noun: string) => `Yes, we have ${n} ${brand} ${noun} available. I can show you the newest ones.`,
    so: (n: number, brand: string, noun: string) => `Haa, waxaan haynaa ${n} ${brand} ${noun} oo diyaar ah. Kuwa ugu cusub ayaan kuu soo bandhigi karaa.`,
    ar: (n: number, brand: string, noun: string) => `\u0646\u0639\u0645\u060c \u0644\u062f\u064a\u0646\u0627 ${n} ${brand} \u0645\u062a\u0648\u0641\u0631\u0629. \u064a\u0645\u0643\u0646\u0646\u064a \u0623\u0646 \u0623\u0631\u064a\u0643 \u0623\u062d\u062f\u062b\u0647\u0627.`,
    zh: (n: number, brand: string, noun: string) => `\u662f\u7684\uff0c\u6211\u4eec\u6709 ${n} \u53f0 ${brand} ${noun} \u53ef\u4f9b\u9009\u62e9\uff0c\u53ef\u4ee5\u7ed9\u60a8\u770b\u6700\u65b0\u7684\u3002`,
  },
  brandNo: {
    en: (brand: string) => `We don't currently have a ${brand} in our sales inventory. I can help you check another brand.`,
    so: (brand: string) => `Hadda ${brand} kama jiro inventory-ga iibka. Waxaan kaa caawin karaa nooc kale.`,
    ar: (brand: string) => `\u0644\u0627 \u064a\u0648\u062c\u062f ${brand} \u062d\u0627\u0644\u064a\u0627\u064b \u0641\u064a \u0645\u062e\u0632\u0648\u0646\u0646\u0627. \u064a\u0645\u0643\u0646\u0646\u064a \u0645\u0633\u0627\u0639\u062f\u062a\u0643 \u0628\u0645\u0627\u0631\u0643\u0629 \u0623\u062e\u0631\u0649.`,
    zh: (brand: string) => `\u76ee\u524d\u9500\u552e\u5e93\u5b58\u91cc\u6ca1\u6709 ${brand}\uff0c\u6211\u53ef\u4ee5\u5e2e\u60a8\u770b\u770b\u5176\u4ed6\u54c1\u724c\u3002`,
  },
  bodyNo: {
    en: (body: string) => `We don't have a ${body} listed right now, but our team can source one for you. What budget do you have in mind, and which country should it go to?`,
    so: (body: string) => `Hadda ${body} lama hayo, laakiin kooxdayada ayaa kuu raadin karta. Miisaaniyaddaadu waa imisa, waddankee ayaa loo dirayaa?`,
    ar: (body: string) => `\u0644\u0627 \u064a\u0648\u062c\u062f ${body} \u0645\u062a\u0648\u0641\u0631 \u062d\u0627\u0644\u064a\u0627\u064b\u060c \u0644\u0643\u0646 \u064a\u0645\u0643\u0646 \u0644\u0641\u0631\u064a\u0642\u0646\u0627 \u062a\u0648\u0641\u064a\u0631\u0647. \u0645\u0627 \u0647\u064a \u0645\u064a\u0632\u0627\u0646\u064a\u062a\u0643 \u0648\u0625\u0644\u0649 \u0623\u064a \u0628\u0644\u062f\u061f`,
    zh: (body: string) => `\u76ee\u524d\u6ca1\u6709\u5728\u552e\u7684${body}\uff0c\u4f46\u6211\u4eec\u53ef\u4ee5\u5e2e\u60a8\u5bfb\u627e\u3002\u60a8\u7684\u9884\u7b97\u662f\u591a\u5c11\uff0c\u8fd0\u5230\u54ea\u4e2a\u56fd\u5bb6\uff1f`,
  },
  matching: {
    en: (n: number, noun: string) => `Yes, we have ${n} matching ${noun}. Here are the newest:`,
    so: (n: number, noun: string) => `Haa, waxaan haynaa ${n} ${noun} oo u dhigma. Kuwa ugu cusub:`,
    ar: (n: number, noun: string) => `\u0646\u0639\u0645\u060c \u0644\u062f\u064a\u0646\u0627 ${n} \u0645\u062a\u0648\u0641\u0631\u0629. \u0623\u062d\u062f\u062b\u0647\u0627:`,
    zh: (n: number, noun: string) => `\u662f\u7684\uff0c\u6709 ${n} \u53f0\u7b26\u5408\u6761\u4ef6\uff0c\u4ee5\u4e0b\u662f\u6700\u65b0\u7684\uff1a`,
  },
  listTail: {
    en: 'Tell me your budget or preferred brand and I will narrow it down.',
    so: 'Ii sheeg miisaaniyadaada ama nooca aad rabto, waan kuu soo gaabinayaa.',
    ar: '\u0623\u062e\u0628\u0631\u0646\u064a \u0628\u0645\u064a\u0632\u0627\u0646\u064a\u062a\u0643 \u0623\u0648 \u0627\u0644\u0645\u0627\u0631\u0643\u0629 \u0627\u0644\u062a\u064a \u062a\u0641\u0636\u0644\u0647\u0627 \u0648\u0633\u0623\u0636\u064a\u0642 \u0627\u0644\u062e\u064a\u0627\u0631\u0627\u062a.',
    zh: '\u544a\u8bc9\u6211\u60a8\u7684\u9884\u7b97\u6216\u559c\u6b22\u7684\u54c1\u724c\uff0c\u6211\u5e2e\u60a8\u7f29\u5c0f\u8303\u56f4\u3002',
  },
  // The next step after showing real vehicles: do not keep asking for a budget/brand they just gave.
  nextStep: {
    en: 'Which one do you like? Tell me the model or the price and I will send you its photos and details.',
    so: 'Midkee ayaad jeceshahay? Ii sheeg nooca ama qiimaha, sawirro iyo faahfaahin ayaan kuu soo dirnaa.',
    ar: '\u0623\u064a\u0648\u0627\u062d\u062f\u0629 \u062a\u0639\u062c\u0628\u0643\u061f \u0623\u062e\u0628\u0631\u0646\u064a \u0628\u0627\u0644\u0637\u0631\u0627\u0632 \u0623\u0648 \u0627\u0644\u0633\u0639\u0631 \u0648\u0633\u0623\u0631\u0633\u0644 \u0644\u0643 \u0627\u0644\u0635\u0648\u0631 \u0648\u0627\u0644\u062a\u0641\u0627\u0635\u064a\u0644.',
    zh: '\u60a8\u559c\u6b22\u54ea\u4e00\u8f86\uff1f\u544a\u8bc9\u6211\u578b\u53f7\u6216\u4ef7\u683c\uff0c\u6211\u5c31\u7ed9\u60a8\u53d1\u7167\u7247\u548c\u8be6\u60c5\u3002',
  },
};
type L = 'en' | 'so' | 'ar' | 'zh';
const pick = (lang: string) => (['en', 'so', 'ar', 'zh'].includes(String(lang)) ? String(lang) as L : 'en');

/**
 * Build the short grounded answer for an inventory question.
 * `totalAi` = how many vehicles the AI may sell at all (used for the honest zero-inventory case).
 */
export function inventoryAnswer(intent: InventoryIntent, cars: InvCar[], lang: string, opts: { totalAi?: number } = {}) {
  const L = pick(lang);
  const totalAi = opts.totalAi == null ? cars.length : Number(opts.totalAi);
  if (!totalAi) return { text: T.zero[L], needsStaff: true };            // nothing enabled: honest, ask staff
  const n = cars.length;
  const noun = intent.category === 'motorcycle' ? 'motorcycles' : intent.category === 'machinery' ? 'machines' : intent.category === 'car' ? 'cars' : 'vehicles';
  const hasFilter = intent.minYear != null || intent.maxYear != null || intent.minPrice != null || intent.maxPrice != null || intent.minCc != null || intent.maxCc != null || intent.maxMileage != null || intent.transmission != null || intent.fuel != null || intent.steering != null || intent.color != null;
  const reqBits: string[] = [];
  if (intent.steering === 'RHD') reqBits.push('right-hand drive');
  if (intent.minCc != null && intent.maxCc != null) reqBits.push(`${Math.round((intent.minCc + intent.maxCc) / 2)}cc`);
  if (intent.transmission) reqBits.push(intent.transmission);
  if (intent.fuel) reqBits.push(intent.fuel);
  if (intent.maxMileage != null) reqBits.push(`under ${Number(intent.maxMileage).toLocaleString('en-US')} km`);
  if (intent.color) reqBits.push(intent.color);
  if (!n && L === 'en' && hasFilter) return { text: intent.kind === 'brand' ? `We don't currently have any ${String(intent.brand)} ${noun}${reqBits.length ? ` with ${reqBits.join(', ')}` : ''} matching those requirements. Try a wider budget or another model — tell me what matters most and I'll check what's available.` : `We don't currently have any ${noun}${reqBits.length ? ` with ${reqBits.join(', ')}` : ''} matching those requirements. Try a wider range or tell me what matters most.`, needsStaff: false };
  if (intent.kind === 'brand' && !n) return { text: T.brandNo[L](String(intent.brand)), needsStaff: false };
  // A body type we do not stock (e.g. "do you have pick up"): say so honestly and offer sourcing -
  // never "Let me confirm" and never "Yes, we have N vehicles".
  if (!n && intent.bodyType) return { text: T.bodyNo[L](intent.bodyType === 'pickup' ? 'pickup' : intent.bodyType.toUpperCase() === 'SUV' ? 'SUV' : intent.bodyType), needsStaff: false };
  if (!n) return { text: L === 'en' ? `We don't currently have any ${noun} matching that request. Tell me another brand or budget and I'll check the current stock.` : T.exists[L](totalAi, 'vehicles'), needsStaff: false };
  if (intent.kind === 'exists') return { text: T.exists[L](n, noun), needsStaff: false }; // 'exists' means the filtered class itself (e.g. 213 cars, not all 272 vehicles)
  const lines = cars.slice(0, 3).map((c) => `- ${carTitle(c)}${money(c) ? ` - ${money(c)}` : ''}${c.stock_no ? ` (${c.stock_no})` : ''}`);
  const head = intent.kind === 'brand' ? T.brandYes[L](n, String(intent.brand), noun) : T.matching[L](n, noun);
  return { text: `${head}\n${lines.join('\n')}\n${T.nextStep[L]}`, needsStaff: false };
}
