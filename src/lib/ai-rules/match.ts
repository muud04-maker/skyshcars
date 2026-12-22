/*
  Strict vehicle matching (pure: no DB, no network, fully testable offline).
  Built for Facebook/ad referral headlines and for customer messages.

  Rules:
  - A match needs brand and/or model evidence, or an exact stock number.
  - Generic words (hybrid, SUV, automatic, petrol, LHD, ...) NEVER create a match on their own.
  - Year is a filter, never a match on its own.
  - Never force a wrong match: when several cars are equally likely we return a short candidate list.
*/

export type VehicleLite = {
  id: number; stock_no?: string | null; brand?: string | null; model?: string | null;
  trim_name?: string | null; model_year?: number | null; category?: string | null;
};
export type MatchResult = { kind: 'one' | 'candidates' | 'none'; vehicle?: VehicleLite; list?: VehicleLite[]; reason: string; strongName?: boolean };

const GENERIC_WORDS = new Set([
  'hybrid', 'suv', 'petrol', 'gasoline', 'gas', 'diesel', 'electric', 'ev', 'automatic', 'auto', 'manual',
  'sedan', 'saloon', 'hatchback', 'coupe', 'convertible', 'wagon', 'estate', 'van', 'truck', 'pickup', 'bus',
  'car', 'cars', 'vehicle', 'vehicles', 'unit', 'stock', 'price', 'cost', 'photo', 'photos', 'picture',
  'pictures', 'pic', 'pics', 'video', 'info', 'information', 'details', 'available', 'availability', 'new',
  'used', 'clean', 'cheap', 'budget', 'mileage', 'km', 'kms', 'year', 'model', 'brand', 'color', 'colour',
  'white', 'black', 'silver', 'grey', 'gray', 'red', 'blue', 'green', 'brown', 'left', 'right', 'hand',
  'drive', 'lhd', 'rhd', 'seats', 'seater', 'sunroof', 'engine', 'transmission', 'fuel', 'and', 'the',
  'for', 'with', 'please', 'send', 'show', 'share', 'give', 'want', 'need', 'looking', 'this', 'that',
  'both', 'ok', 'okay', 'yes', 'no', 'hello', 'hi', 'hey', 'good', 'more', 'about', 'any', 'have', 'you',
  // question / function words: never brand or model evidence on their own
  'how', 'much', 'many', 'is', 'are', 'am', 'was', 'were', 'be', 'been', 'being', 'it', 'do', 'does',
  'did', 'will', 'would', 'can', 'could', 'should', 'shall', 'may', 'might', 'must', 'my', 'our', 'your',
  'me', 'us', 'we', 'they', 'them', 'he', 'she', 'him', 'her', 'his', 'who', 'whose', 'what', 'when',
  'where', 'which', 'why', 'there', 'here', 'if', 'then', 'than', 'so', 'too', 'also', 'just', 'now',
  'still', 'really', 'very', 'sir', 'madam', 'bro', 'brother', 'sister', 'friend', 'get', 'tell', 'know',
  'let', 'see', 'look', 'like', 'help',
  // "pick up" / "pick-up" is a body type, never a model name; common request words likewise
  'pick', 'up', 'images', 'image', 'asked', 'ask', 'pictures', 'interested', 'cheaper', 'expensive',
  // Real-chat filler and currency words: none of these names a model; they used to become fake
  // "we don't have a Kawasaki Usd in stock" replies (Dec 21 audit).
  'motorcycle', 'motorcycles', 'motorbike', 'motorbikes', 'scooter', 'scooters', 'moped', 'mopeds',
  'atv', 'atvs', 'tricycle', 'tricycles', 'possible', 'find', 'near', 'same', 'pricing', 'priced',
  'usd', 'us', 'dollar', 'dollars', 'euro', 'euros', 'gbp', 'aed', 'sar', 'naira', 'cedi', 'rand',
  // Price/comparison words are not a model name ("Honda Fit under $3,000" must not become "Honda Fit Under").
  'under', 'over', 'below', 'above', 'less', 'more', 'than', 'around', 'between', 'maximum', 'minimum', 'max', 'min', 'cheaper',
  // Scooter / motorcycle brands we do not stock: a requested brand is not a 'missing model'.
  'sym', 'kymco', 'vespa', 'piaggio', 'aprilia', 'ducati', 'triumph', 'harley', 'ktm', 'husqvarna', 'cfmoto', 'benelli',
  // Dec 22 live failures: pasted listing text and normal questions left these words unexplained,
  // producing nonsense denials such as "We don't currently have a BMW Manufacturer Brilliance ...".
  'these', 'those', 'models', 'variant', 'variants', 'trim', 'trims',
  'four', 'six', 'eight', 'cylinder', 'cylinders', 'cyl',
  'cvt', 'dct', 'dsg', 'awd', '4wd', '2wd', 'rwd', 'fwd', '4x4', '4by4',
  'turbo', 'turbocharged', 'seat', 'doors', 'door', 'suvs', 'sedans', 'hatchbacks',
  'coupes', 'convertibles', 'wagons', 'vans', 'trucks', 'pickups', 'buses',
]);

/*
  Dec 22 live failures: customers paste the full product title that staff sent them
  ("BMW X1 ... petrol · Manufacturer: BMW Brilliance · Manufacturing date: June 2018 · Engine: ...").
  The spec fields are not part of the vehicle's name and a "Price: $11,606" field is not a budget.
  Strip those fields before any match, budget or "missing model" decision.
*/
const SPEC_FIELD = /^(?:manufacturer|manufacture date|manufacturing date|engine|transmission|displacement|colour|color|actual mileage|mileage|insurance|price|selling price|steering|fuel|fuel type|body type|drive type|drivetrain|seats?|location|stock(?: no\.?| number)?|condition|vin|model year|year|make|model|power|torque|emission|warranty|registered|registration|ownership|import year|seating capacity|doors?)\s*[:：]/i;
const LISTING_SPLIT = /\s*[·•|\u2022]\s*|\n+/;

/** Remove the spec-field sections of a pasted listing, keeping its vehicle-name heading. */
export function stripSpecFields(text: unknown): string {
  const src = String(text == null ? '' : text);
  if (!src.trim()) return '';
  const parts = src.split(LISTING_SPLIT).map((x) => x.trim()).filter(Boolean);
  const kept = parts.filter((p) => !SPEC_FIELD.test(p.replace(/^[^A-Za-z0-9]+/, '')));
  const out = kept.join(' · ').replace(/\s+/g, ' ').trim();
  return out || src.trim();
}

/** True when the text looks like a pasted listing with labelled spec fields. */
export function isListingPaste(text: unknown): boolean {
  const src = String(text == null ? '' : text);
  return /[·•|\u2022]\s*(?:manufacturer|manufacturing date|engine|transmission|displacement|colou?r|actual mileage|mileage|insurance|price)\s*:/i.test(src)
    || /\n\s*(?:manufacturer|manufacturing date|engine|transmission|displacement|colou?r|price)\s*:/i.test(src);
}

/** Classic edit distance, used only to forgive typos such as "corrola" -> "corolla". */
export function editDistance(a: string, b: string) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 99;
  const prev = new Array(b.length + 1);
  const cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
  }
  return prev[b.length];
}

export function normalize(s: unknown) {
  return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
const compact = (s: unknown) => normalize(s).replace(/ /g, '');
const tokens = (s: unknown) => normalize(s).split(' ').filter(Boolean);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** True when the query contains the given phrase as whole words. */
function hasPhrase(q: string, phrase: string) {
  if (!phrase) return false;
  return new RegExp(`\\b${escapeRe(phrase)}\\b`).test(q);
}
const SPEC_TOKEN = /^\d+(?:\.\d+)?(?:cc|ccm|hp|kw|kms?|kg|mm|cm|mi|miles?|litres?|liters?|cylinders?|gears?|seats?|seater|doors?|v)$/i;
const meaningful = (t: string) => t.length >= 3 && !GENERIC_WORDS.has(t) && !/^\d+$/.test(t) && !SPEC_TOKEN.test(t);

/** Every run of 1..4 adjacent query tokens, joined the way a compact vehicle field is written ("mt 09" -> "mt09"). */
function tokenJoins(s: unknown) {
  const ts = tokens(s); const out = new Set<string>();
  for (let i = 0; i < ts.length; i++) { let j = ''; for (let k = i; k < Math.min(ts.length, i + 4); k++) { j += ts[k]; out.add(j); } }
  return out;
}
/** Only joins that span 2+ adjacent words ("mt 09" -> mt09), not the single words themselves. */
function multiTokenJoins(s: unknown) {
  const ts = tokens(s); const out = new Set<string>();
  for (let i = 0; i < ts.length; i++) { let j = ts[i]; for (let k = i + 1; k < Math.min(ts.length, i + 4); k++) { j += ts[k]; out.add(j); } }
  return out;
}

/*
  Category separation. A motorcycle referral must never resolve to a car just because the brand
  matches ("Honda CBR1000" -> "Honda XR-V"). Motorcycle words win when a text mentions both, because
  our own page name ("Sky Cars & Motorcycles") appears in ad copy.
*/
export const MOTORCYCLE_RE = /\b(motorcycles?|motorbikes?|bikes?|scooters?|mopeds?|atvs?|moto|quad)\b/i;
export const CAR_RE = /\b(cars?|suvs?|sedans?|saloon|hatchback|coupe|pickup|vans?|trucks?|automobiles?|jeep)\b/i;

/** The vehicle category a text is talking about (null when it does not say). */
export function categoryHint(text: unknown): 'motorcycle' | 'car' | null {
  const t = String(text == null ? '' : text);
  if (!t.trim()) return null;
  if (MOTORCYCLE_RE.test(t)) return 'motorcycle';
  if (CAR_RE.test(t)) return 'car';
  return null;
}

/** Tokens of the query that no candidate explains: the evidence that we did not find what was named. */
export function unexplainedTokens(query: unknown, list: VehicleLite[] = []) {
  const q = normalize(stripSpecFields(query));
  if (!q) return [] as string[];
  const haystack = list.map((v) => `${normalize(v.brand)} ${normalize(v.model)} ${normalize(v.trim_name)}`).join(' ');
  const hayCompact = compact(haystack);
  const hayTokens = tokens(haystack);
  const out: string[] = [];
  for (const t of tokens(q)) {
    if (!meaningful(t)) continue;
    if (new RegExp(`\\b${escapeRe(t)}\\b`).test(haystack)) continue;
    if (t.length >= 4 && hayCompact.includes(t)) continue;
    // A one-letter typo or a trailing plural is not a "missing model".
    if (t.length >= 3 && t.endsWith('s') && new RegExp(`\\b${escapeRe(t.slice(0, -1))}\\b`).test(haystack)) continue;
    if (t.length >= 5 && hayTokens.some((h) => h.length >= 5 && Math.abs(h.length - t.length) <= 2 && editDistance(t, h) <= (Math.max(t.length, h.length) >= 6 ? 2 : 1))) continue;
    out.push(t);
  }
  return out;
}

/** The whole text is generic filler ("hybrid suv", "send photos") with no brand/model evidence. */
export function isGenericOnly(text: unknown) {
  const q = normalize(text);
  if (!q) return true;
  const stocks = q.match(/sc[\s-]?0*\d{1,6}/g) || [];
  if (stocks.length) return false;
  return !tokens(q).some(meaningful);
}

function stockDigits(v: unknown) {
  const d = String(v == null ? '' : v).toLowerCase().replace(/[^0-9]/g, '').replace(/^0+/, '');
  return d ? 'sc' + d : '';
}
function yearIn(q: string) {
  const m = q.match(/(?:19[89]\d|20[0-4]\d)/);
  return m ? Number(m[0]) : null;
}

/**
 * Match one query against a list of vehicles. Returns exactly one confident car, or a short
 * candidate list, or nothing. Never invents a match.
 */
export function matchVehicles(query: unknown, list: VehicleLite[] = []): MatchResult {
  const q = normalize(stripSpecFields(query));
  if (!q) return { kind: 'none', reason: 'empty_query' };
  if (!list.length) return { kind: 'none', reason: 'empty_inventory' };

  // 1. Exact stock number ("SC-10234", "SC 10234") or a full SKY-… stock code.
  const skyStockQuery = Array.from(new Set((q.match(/sky-[a-z0-9-]{5,40}/g) || [])));
  if (skyStockQuery.length) { const skyHit = list.filter((v) => v.stock_no && skyStockQuery.includes(String(v.stock_no).toLowerCase())); if (skyHit.length === 1) return { kind: 'one', vehicle: skyHit[0], reason: 'stock_number' }; if (skyHit.length > 1) return { kind: 'candidates', list: skyHit.slice(0, 6), reason: 'stock_number' }; }
  const newStockQuery = Array.from(new Set((q.match(/\ba\d{3,}\b/g) || [])));
  if (newStockQuery.length) { const newHit = list.filter((v) => v.stock_no && newStockQuery.includes(String(v.stock_no).toLowerCase())); if (newHit.length === 1) return { kind: 'one', vehicle: newHit[0], reason: 'stock_number' }; if (newHit.length > 1) return { kind: 'candidates', list: newHit.slice(0, 6), reason: 'stock_number' }; }
  // 1. Exact stock number ("SC-10234", "sc 10234").
  const stockQuery = Array.from(new Set((q.match(/sc[\s-]?0*\d{1,6}/g) || []).map(stockDigits).filter(Boolean)));
  if (stockQuery.length) {
    const hit = list.filter((v) => v.stock_no && stockQuery.includes(stockDigits(v.stock_no)));
    if (hit.length === 1) return { kind: 'one', vehicle: hit[0], reason: 'stock_number' };
    if (hit.length > 1) return { kind: 'candidates', list: hit.slice(0, 6), reason: 'stock_number' };
  }

  const qJoins = tokenJoins(q);
  const qJoinMulti = multiTokenJoins(q);
  const qTokens = new Set(tokens(q));
  const year = yearIn(q);
  const wantCategory = categoryHint(q);

  const scored = list.map((v) => {
    const brand = normalize(v.brand);
    const model = normalize(v.model);
    const trim = normalize(v.trim_name);

    const phrase = (text: string) => !!text && hasPhrase(q, text);
    const tokenPart = (text: string) => tokens(text).some((t) => meaningful(t) && qTokens.has(t));
    // Whole-token joins only: a raw substring test matched Honda "Fit" inside "picture of it".
    const compactPart = (text: string) => { const c = compact(text); return c.length >= 3 && meaningful(c) && qJoins.has(c); };
    // Dec 22: dirty brand cells ("Yamaha MT-09" + model "Yamaha MT-09") never matched a
    // model-only query like "MT_09". Any adjacent-token join of brand/model/trim that appears
    // as a whole token run in the query is real model evidence too.
    const textJoins = multiTokenJoins(`${brand} ${model} ${trim}`);
    let joinHit = false;
    for (const j of qJoinMulti) if (j.length >= 3 && meaningful(j) && textJoins.has(j)) { joinHit = true; break; }

    const brandHit = phrase(brand) || tokenPart(brand);
    const modelHit = phrase(model) || tokenPart(model) || compactPart(model) || joinHit;
    const trimHit = phrase(trim) || compactPart(trim);
    // "strongName" = full model/trim phrase, or an adjacent-word model join (mt09), NOT a lone
    // generic token inside a longer model. Dec 22: "Bonjour ... en savoir plus" matched the
    // Changan "Eado PLUS" on the single word "plus" and replied about an unrelated car.
    const nameHit = phrase(model) || compactPart(model) || joinHit || phrase(trim) || compactPart(trim);
    const modelPhraseHit = phrase(model);
    const knownCategory = v.category === 'car' || v.category === 'motorcycle' ? String(v.category) : null;
    return { v, brandHit, modelHit, trimHit, nameHit, modelPhraseHit, knownCategory, score: (brandHit ? 1 : 0) + (modelHit ? 2 : 0) + (trimHit ? 2 : 0) };
  });

  let pool = scored.filter((s) => s.brandHit || s.modelHit);
  if (!pool.length) return { kind: 'none', reason: 'no_brand_or_model' };

  // A stated category is a hard filter: a motorcycle query can never fall back to a car of the
  // same brand (the "Honda CBR1000 -> Honda XR-V" failure).
  if (wantCategory) {
    const same = pool.filter((s) => s.knownCategory === wantCategory);
    const unknown = pool.filter((s) => !s.knownCategory);
    const chosen = same.length ? same : unknown;
    if (!chosen.length) return { kind: 'none', reason: 'category_mismatch' };
    pool = chosen;
  }

  if (year) {
    const exactYear = pool.filter((s) => Number(s.v.model_year) === year);
    // A stated year narrows the field; if nothing matches it we stay honest and offer candidates.
    if (exactYear.length) pool = exactYear;
  }

  // Evidence rule: brand-only evidence may never be forced into a single vehicle when the query
  // names something we do not have. "Honda CBR1000" must not resolve to the only Honda (XR-V).
  const strong = (s: { modelHit: boolean; trimHit: boolean }) => s.modelHit || s.trimHit;
  const unexplained = unexplainedTokens(q, list);
  if (pool.length === 1) {
    if (!strong(pool[0]) && unexplained.length) return { kind: 'none', reason: 'brand_only_insufficient' };
    return { kind: 'one', vehicle: pool[0].v, reason: 'brand_or_model', strongName: pool[0].nameHit };
  }

  const max = Math.max(...pool.map((s) => s.score));
  const best = pool.filter((s) => s.score === max);
  if (best.length > 1) {
    // Prefer the unique candidate whose full name phrase occurs in the query.
    // Live 941: 'Kawasaki Ninja 400 2021 400cc ... $3,594' tied A559 Ninja 400 with A533 Z400 on the shared '400' token.
    const namedBest = best.filter((s) => s.modelPhraseHit);
    if (namedBest.length === 1) return { kind: 'one', vehicle: namedBest[0].v, reason: 'best_match', strongName: true };
  }
  if (best.length === 1) {
    if (!strong(best[0]) && unexplained.length) return { kind: 'candidates', list: best.map((s) => s.v), reason: 'brand_only_insufficient' };
    return { kind: 'one', vehicle: best[0].v, reason: 'best_match', strongName: best[0].nameHit };
  }
  return { kind: 'candidates', list: pool.slice(0, 6).map((s) => s.v), reason: 'ambiguous' };
}

/** Cheap helper for the reply engine: a short human list of candidate cars ("2019 Toyota Harrier (SC-1)"). */
export function describeVehicle(v: VehicleLite | null | undefined) {
  if (!v) return '';
  return [v.model_year, v.brand, v.model, v.trim_name].filter(Boolean).join(' ') || String(v.stock_no || `#${v.id}`);
}
