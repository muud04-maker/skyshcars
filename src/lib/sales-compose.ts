import {shortPrice} from './ai-rules/turn-review';
import {isFxQuestion} from './fx-rates';
import {isNegotiationQuestion} from './negotiation-policy';
/*
  Builds the reply text for a customer burst (no sending). Used by the sales engine and the admin
  "Test the AI" box. Parts 3-5 extend this: referral, strict matching, context, slots.
*/
import { salesReply, AI_MODEL, allowedVehicleNames } from './ai';
import { planPhotos } from './whatsapp-photos';
import { aiCarById, loadAiCars } from './ai-catalog';
import { alternativeLines, alternatives, carTitle, clarifyVehicle, soldVehicleReply, vehicleDetails, vehicleIntent } from './ai-rules/vehicle-answer';
import { publicVehicleByStockOrUrl } from './vehicles';
import { detectLanguage } from './ai-rules/welcome';
import { shouldHold } from './ai-rules/hold';
import { isQuestion, isRequest } from './intent';
import { history } from './conversations';
import { getState, saveSlots } from './conversation-state';
import { isHardcodedLang, languageName, type LangCode } from './ai-rules/language';
import { detectCustomerLanguage, saveDetectedLanguage } from './language-detect';
import { budgetRange, filterInventory, inventoryAnswer, inventoryIntent } from './ai-rules/inventory-intent';
import { buyingSignal, needsHumanNow, signalNextStep, signalStaffReason } from './ai-rules/buying-signal';
import { flagForStaff } from './conversation-state';
import { createTask } from './staff-tasks';
import { DEFAULT_POLICY, getBusinessPolicy, policyNote } from './business-policy';
import { isGenericOnly, normalize, matchVehicles, unexplainedTokens, stripSpecFields, isListingPaste } from './ai-rules/match';
import { planPhotosForVehicles } from './whatsapp-photos';
import { yearsIn, namedSpecificModel, narrowToNamedModel, sameModel } from './ai-rules/photo-pick';
import { decideHold } from './ai-rules/answer-guard';
import { staffReferenceNote } from './staff-playbook';
import { setCurrentCar } from './conversation-state';
import { awarenessNote } from './conversation-awareness';

/** Recent customer wording (for language inheritance when the latest message is short/ambiguous). */
async function recentCustomerText(conversationId?: number) {
  if (!conversationId) return '';
  try {
    const past = await history(conversationId, 12);
    return past.filter((m: any) => String(m.sender) === 'customer').slice(-5).map((m: any) => String(m.body || '')).join(' ');
  } catch { return ''; }
}

async function recentEmotionalContext(conversationId:number|undefined,latest:string){
  if(!conversationId)return awarenessNote(latest,[],[]);
  try{
    const past=await history(conversationId,24);
    const customer=past.filter((m:any)=>String(m.sender)==='customer').slice(-8).map((m:any)=>String(m.body||''));
    const ai=past.filter((m:any)=>String(m.sender)==='ai').slice(-5).map((m:any)=>String(m.body||''));
    return awarenessNote(latest,customer,ai);
  }catch{return awarenessNote(latest,[],[])}
}

/** Explicit admin-set preferred language (authoritative when the latest message is ambiguous). */
async function preferredLanguageOf(conversationId?: number) {
  if (!conversationId) return null;
  try {
    const { one } = await import('./db');
    const r = await one<any>('SELECT c.preferred_language FROM conversations co LEFT JOIN customers c ON c.id=co.customer_id WHERE co.id=? LIMIT 1', [conversationId]);
    return r?.preferred_language || null;
  } catch { return null; }
}

/**
 * Brief items 50/78: stocks this customer already declined. Stored as an admin-set customer fact
 * (customer-scoped, never global) and used to filter alternatives so a rejected option never comes back.
 */
async function rejectedStocksFor(conversationId?: number): Promise<string[]> {
  if (!conversationId) return [];
  try {
    const { one } = await import('./db');
    const r = await one<any>(`SELECT f.fact_value FROM customer_facts f
      JOIN conversations c ON c.customer_id=f.customer_id
      WHERE c.id=? AND f.fact_key='rejected_vehicles' AND f.active=1 LIMIT 1`, [conversationId]);
    return String(r?.fact_value || '').split(',').map((s: string) => s.trim()).filter(Boolean);
  } catch { return []; }
}
import type { ComposeIn, ComposeOut } from './ai-rules/engine-core';

export function welcomeNote(i: { welcomeDue: boolean }) {
  return i.welcomeDue
    ? 'The system automatically adds our website and WhatsApp group invitation after your answer. Do NOT include any website or group link yourself.'
    : 'The welcome (website + WhatsApp group invitation) was already sent to this customer earlier. Do NOT send our website or group link again unless the customer explicitly asks for it.';
}

/** Short "here are the exact units, photos coming" lines when a customer names a specific model. */
const MODEL_PHOTOS = {
  en: { head: 'Yes, we have it:', tail: 'Sending you the real photos now. Which one do you like?' },
  so: { head: 'Haa, waan haynaa:', tail: 'Sawirada dhabta ah ayaan hadda kuu soo dirayaa. Midkee ayaad jeceshahay?' },
  ar: { head: '\u0646\u0639\u0645\u060c \u0645\u062a\u0648\u0641\u0631\u0629:', tail: '\u0623\u0631\u0633\u0644 \u0644\u0643 \u0627\u0644\u0635\u0648\u0631 \u0627\u0644\u062d\u0642\u064a\u0642\u064a\u0629 \u0627\u0644\u0622\u0646. \u0623\u064a\u0647\u0627 \u064a\u0639\u062c\u0628\u0643\u061f' },
  zh: { head: '\u6709\u7684\uff1a', tail: '\u73b0\u5728\u7ed9\u60a8\u53d1\u5b9e\u62cd\u7167\u7247\uff0c\u60a8\u559c\u6b22\u54ea\u4e00\u53f0\uff1f' },
};

const money = (n: any) => { const v = Number(n); return Number.isFinite(v) && v > 0 ? '$' + v.toLocaleString('en-US') : ''; };

/** Part 3: what the AI knows and must say when the customer tapped a Facebook ad/post. */
export function referralNote(i: ComposeIn) {
  if (!i.referral) return '';
  const v: any = i.referralVehicle;
  if (!v) {
    const cs: any[] = Array.isArray(i.referralCandidates) ? i.referralCandidates : [];
    if (cs.length) {
      const lines = cs.slice(0, 8).map((c: any) => {
        const title = [c.model_year, c.brand, c.model, c.trim_name].filter(Boolean).join(' ');
        const price = Number(c.price_usd) > 0 ? ' — $' + Number(c.price_usd).toLocaleString('en-US') : '';
        const stock = c.stock_no ? ' (stock ' + c.stock_no + ')' : '';
        return '- ' + title + price + stock;
      }).join('\n');
      return ' The customer arrived by tapping our shared Facebook advertisement. The verified vehicles featured in that ad are:\n' + lines + '\nAcknowledge the ad and show these options; NEVER say the ad details did not come through. Ask which of these vehicles they want to explore. Do not assume one model was meant. Use only their verified prices, years and stock above, and do not invent discounts or shipping. If the customer wants something else, search the live AI catalog and offer matching vehicles from our inventory. NEVER ask for a stock number - refer to vehicles by model and price (for example the 2021 Kawasaki Ninja 400 at $3,594).';
    }
    const h: any = i.referralHint || {};
    const known = carTitle({ model_year: h.year || null, brand: h.brand || null, model: h.model || null });
    if (h.brand || h.model) {
      return ` The customer arrived by tapping a Facebook ad/post that identifies ${known}. The exact stock unit is NOT verified, so do NOT guess a stock number, price or availability and do NOT ask "Which vehicle?" Acknowledge ${known} and ask for the advertisement link, screenshot, model or price needed to confirm the exact unit.`;
    }
    return ' The customer arrived by tapping a Facebook ad/post, but the backend did not receive the advertisement title or vehicle name. Do not ask "Which vehicle?" as if the customer omitted it. Say briefly that the ad details did not reach us and ask for the advertisement link or a screenshot so the exact vehicle can be checked. Never invent what the post said.';
  }
  const title = [v.model_year, v.brand, v.model, v.trim_name].filter(Boolean).join(' ') || `stock ${v.stock_no || ''}`;
  const status = String(v.status || '').toLowerCase();
  // The exact unit is known but is not for sale right now (sold / reserved / hidden).
  if (i.referralAiEnabled === false && status && status !== 'available') {
    return ` The customer tapped the Facebook post for ${title}${v.stock_no ? ` (our stock ${v.stock_no})` : ''}, but that car is NOT available for sale right now. Say briefly that it is not available right now, do NOT quote a price and do NOT offer photos of it, then offer one or two alternatives we can sell.`;
  }
  /*
    The exact unit is available but not enabled for AI quoting. Use only the fields we really have
    (name / year / stock) and say the team will confirm the price and photos - never invent them.
  */
  if (i.referralAiEnabled === false) {
    return ` The customer tapped our Facebook post for exactly this unit: ${title}${v.stock_no ? `, stock ${v.stock_no}` : ''}. It is available. Use ONLY its name, year and stock number from the data - do NOT state or invent a price, mileage, engine or transmission, and do NOT promise photos. Say briefly that our team will confirm the current price and real photos for them, then offer the next step. Do NOT ask which vehicle they mean.`;
  }
  const bits = [money(v.price_usd) && `price ${money(v.price_usd)}`, v.transmission, v.fuel_type, v.steering,
    v.mileage_km ? `${Number(v.mileage_km).toLocaleString('en-US')} km` : null].filter(Boolean).join(', ');
  const advertised=Number(i.referralAdvertisedPrice||0);
  const current=Number(v.price_usd||0);
  const priceCorrection=advertised>0&&current>0&&advertised!==current
    ? ` The advertisement displayed $${advertised.toLocaleString('en-US')}, but the verified current price is $${current.toLocaleString('en-US')}. Use the verified current price and briefly note the ad may be outdated.`
    : '';
  const campaign = String(i.referralInstructions || '').replace(/\s+/g, ' ').trim().slice(0, 800);
  return ` The customer tapped our Facebook post for exactly this car: ${title}${v.stock_no ? `, stock ${v.stock_no}` : ''}${bits ? ` (${bits})` : ''}, ${Number(v.exact_photo_count || 0)} exact photo(s) on file. Answer with its name, year, price and the key specs above, then ask ONLY for the destination. Do NOT ask which vehicle they mean.${priceCorrection}${campaign ? ` ACTIVE ADVERTISEMENT INSTRUCTION (never override verified vehicle fields, price, stock, availability, payments, delivery or shipping policy): ${campaign}` : ''}`;
}

export async function composeReply(i: ComposeIn & { dryRun?: boolean }): Promise<ComposeOut> {
  const hasMedia = (i.burst || []).some(b => ['image', 'audio', 'video', 'document'].includes(String(b.message_type)));
  const text = i.words || 'The customer sent a photo/voice note/document without words. Reply briefly and ask what they are looking for.';

 // Persist numeric budget/slot answers here too: the inventory-intent branch returns before buildFacts.
 try {
   if (i.conversationId) {
     const { extractSlots } = await import('./ai-rules/slots');
     const st = await getState(i.conversationId);
     const nextSlots = extractSlots(text, {}, st.slots || {});
     if (JSON.stringify(nextSlots) !== JSON.stringify(st.slots || {})) await saveSlots(i.conversationId, nextSlots as any);
   }
 } catch {}
  // Currency/exchange-rate questions must reach the LLM with live FX context, not the vehicle-clarification branch.
  /*
    Sky Cars business policy (brief sections 2-4): team voice, short replies, answer-first, the official
    shipping ranges and the third-party payment procedure. Loaded per reply from admin settings so staff
    can change it without a code change - never hardcoded in the prompt.
  */
  const policy = await getBusinessPolicy().catch(() => DEFAULT_POLICY);
  const policyText = policyNote(policy);
  /*
    Brief item 6: detect buying signals and hand the moment to a human with ONE relevant next step.
    This only uses existing, verified stores (a staff flag + an event) - it never creates an order,
    a payment record or a fake "reserved" claim, and it never invents terms.
  */
  const signal = buyingSignal(i.words);
  const signalNote = signal ? signalNextStep(signal) : '';
  if (signal && i.conversationId) {
    if (needsHumanNow(signal)) {
      await flagForStaff(Number(i.conversationId), signalStaffReason(signal)).catch(() => {});
    }
    /*
      Brief items 57/58/96-98/104-105: turn real requests into a queued task a human can finish and
      mark done. Deduplicated per chat (one open request per type), never created for a greeting.
    */
    try {
      const cid = Number(i.conversationId);
      if (signal === 'ready_to_buy' || signal === 'payment') {
        await createTask({ type: 'serious_buyer', conversationId: cid, priority: 1, reason: signalStaffReason(signal) });
      } else if (signal === 'shipping' && /\b(to|in)\s+[A-Za-z]/.test(String(i.words || ''))) {
        await createTask({ type: 'freight', conversationId: cid, priority: 3, reason: 'customer asked for shipping to a destination - confirm the freight rate' });
      }
    } catch { /* tasks must never break a reply */ }
  }
  // Customer language: latest message -> explicit admin preference -> recent conversation -> English.
  const [recent,awareness,preferred] = await Promise.all([recentCustomerText(i.conversationId),recentEmotionalContext(i.conversationId,i.words),preferredLanguageOf(i.conversationId)]);
  const lang: LangCode = await detectCustomerLanguage({ conversationId: i.conversationId, latest: i.words, recent, preferred });
  // Remember the detected language additively (no schema change) so the inbox can show it.
  if (i.conversationId && !preferred) await saveDetectedLanguage(i.conversationId, lang);
  const stateForContext: any = i.conversationId ? await getState(i.conversationId).catch(() => null) : null;
  const persistedHint: any = stateForContext?.slots?.referral_hint || null;
  const persistedHintFresh = !!persistedHint && (!persistedHint.saved_at || Date.now() - Number(persistedHint.saved_at) < 30 * 24 * 60 * 60 * 1000);
  const hintTokens = [...normalize(persistedHint?.brand).split(' '), ...normalize(persistedHint?.model).split(' ')].filter((t) => t.length >= 3);
  const messageTokens = new Set(normalize(i.words).split(' '));
  const mentionsPersistedHint = hintTokens.some((t) => messageTokens.has(t));
  const usePersistedHint = !i.referral && persistedHintFresh && (isGenericOnly(i.words) || mentionsPersistedHint);
  const referralHint = i.referralHint || (usePersistedHint ? persistedHint : null);
  const referralContext: ComposeIn = { ...i, referral: i.referral || !!referralHint, referralHint };
  let photoPlan = i.dryRun ? null : await planPhotos(text, i.conversationId).catch(() => null);
  let adVehicle:any=null; if (i.words) { try { adVehicle=await import('./ad-campaigns').then(m=>m.activeAdVehicleForText(i.words)); } catch {} }
  // Recover context when a human-sent vehicle never set conversation_state (e.g. three days later "this one"/shipping).
  let historyVehicle:any=null;
  if(i.words && i.conversationId && !i.referralVehicle && !adVehicle && !Number(stateForContext?.current_vehicle_id||0)){
    try{
      const hist=await history(i.conversationId,30);
      const pool=await loadAiCars();
      for(let hi=hist.length-1;hi>=0;hi--){
        const hm:any=hist[hi]; if(!hm?.body||hm.sender!=='human')continue;
        const mm=matchVehicles(String(hm.body||''),pool as any);
        // Only a strong model/name match counts. 'plus' in 'Puis-je en savoir plus' is not a vehicle.
        if(mm.kind==='one'&&mm.vehicle&&(mm.strongName||mm.reason==='stock_number')){historyVehicle=mm.vehicle;break;}
      }
      if(historyVehicle)await setCurrentCar(Number(i.conversationId),Number(historyVehicle.id),'history_recovery').catch(()=>{});
    }catch{}
  }
  // An unverified referral already gives us a known model. Never let the photo planner fall back to
  // "Which vehicle?" when the honest next step is the ad link or model name.
  if (referralContext.referral && !i.referralVehicle && photoPlan?.status === 'no_vehicle') photoPlan = null;
  /*
    Nov 6 live failure: "Hello do you have pick up" -> "Let me confirm that for you." and later
    "Send me the pictures" got nothing. When the customer wants photos of a body type we do not stock,
    say so honestly, offer sourcing and queue a sourcing task for the team.
  */
  if (photoPlan?.wanted) {
    await createTask({ type: 'sourcing', conversationId: Number(i.conversationId) || null, priority: 3, reason: `customer asked for ${photoPlan.wanted} photos - none listed in the AI catalogue` }).catch(() => {});
    if (isHardcodedLang(lang) && !isNegotiationQuestion(i.words)) {
      const ans = inventoryAnswer({ kind: 'category', bodyType: photoPlan.wanted }, [], lang, { totalAi: 1 });
      return { text: ans.text, lang, model: AI_MODEL, vehicleId: null, photoPlan: null, allowedNames: [], needsStaff: null };
    }
  }
  /*
    Learn from our staff: the most similar past customer questions (other chats) with the staff answer
    that followed. Given to the model as references so it answers like the team does.
  */
  const playbook = (i.words && !i.dryRun) ? await staffReferenceNote(i.words, i.conversationId).catch(() => ({ note: '', refs: [] as any[] })) : { note: '', refs: [] as any[] };
  // Part 4: media we cannot read never causes silence - ask a short, honest clarification.
  const mediaNote = (!i.words && hasMedia) ? await mediaClarificationNote() : '';
  let vehicleFactNote = '';
  // Vehicle context (referral -> current car -> matched record). "more info on this" / "price?" must
  // be answered from the real record - never with a hold. Alternatives are real AI-catalog rows only.
  if (i.words && !photoPlan && !isFxQuestion(i.words)) {
    try {
      const vIntent = vehicleIntent(i.words);
      if (vIntent && vIntent !== 'photos' && vIntent !== 'shipping') {
        /*
          Brief section 6: a stock number or vehicle URL the customer pasted may point at a unit that is
          already SOLD. Answer its real status (never as an offer, never its old price as current) and
          offer verified available alternatives - instead of asking "which car?" or switching to another
          unit because it happens to have photos.
        */
        const namedVehicle = await publicVehicleByStockOrUrl(i.words).catch(() => null);
        if (namedVehicle && String(namedVehicle.status) === 'sold') {
          const cats: any[] = await loadAiCars().catch(() => []);
          const soldAlts = alternatives(cats, { id: namedVehicle.id, category: namedVehicle.category, brand: namedVehicle.brand, price_usd: namedVehicle.price_usd }, { limit: 3, excludeStocks: await rejectedStocksFor(i.conversationId) });
          if (isHardcodedLang(lang) && !isNegotiationQuestion(i.words)) return { text: soldVehicleReply(namedVehicle as any, soldAlts as any, lang), lang, model: AI_MODEL, vehicleId: null, photoPlan, allowedNames: soldAlts.map((c: any) => carTitle(c)), needsStaff: null };
          vehicleFactNote = ` The vehicle the customer referenced (${carTitle(namedVehicle as any)}, stock ${namedVehicle.stock_no}) is SOLD. Say clearly that it is already sold, never quote its old price as a current offer, and offer only these verified available alternatives: ${soldAlts.map((c: any) => carTitle(c)).join('; ') || 'none'}. Answer in ${languageName(lang)} in 1-2 short sentences.`;
        }
        const st: any = stateForContext;
        const currentId = Number(st?.current_vehicle_id || 0);
        const cats: any[] = await loadAiCars().catch(() => []);
        const knownBrands = [...new Set(cats.map((c: any) => String(c.brand || '')).filter(Boolean))];
        const named = inventoryIntent(i.words, knownBrands);
        let current: any = i.referralVehicle || adVehicle || historyVehicle || (currentId ? await aiCarById(currentId).catch(() => null) : null);
        // The stored current unit may have become Sold/Reserved after it left the AI Catalog.
        // Keep its real status instead of forgetting the vehicle and asking "Which vehicle?".
        if (!current && currentId) current = await publicVehicleByStockOrUrl('/vehicles/' + currentId).catch(() => null);
        // A customer message that directly names a stock number / vehicle URL must resolve to that vehicle immediately (not ask which one).
        const direct=matchVehicles(i.words,cats);
        if (namedVehicle) current = namedVehicle;
        else if(direct.kind==='one' && direct.strongName) current=cats.find(v=>v.id===direct.vehicle?.id) || current;
        if(current && String(current.status||'available').toLowerCase()==='available' && !cats.some(v=>Number(v.id)===Number(current.id))){
          await flagForStaff(i.conversationId,'Vehicle requires staff confirmation');
          return {text:'',lang,needsStaff:'This listing is outside the authorized sales catalogue.'};
        }
        const namesAnother = !!(named?.brand && current && String(current.brand || '').toLowerCase() !== String(named.brand).toLowerCase());
        const exactReferralNotQuotable = !!(i.referral && i.referralAiEnabled === false);
        if (exactReferralNotQuotable && current && String(current.status || 'available').toLowerCase() === 'available') {
          await createTask({
            type: 'follow_up', conversationId: Number(i.conversationId) || null, vehicleId: Number(current.id) || null,
            stockNo: current.stock_no || null, priority: 3,
            reason: 'customer arrived from an available referral that is not enabled for AI price/photo answers',
          }).catch(() => {});
        }
        if (current && !namesAnother && !exactReferralNotQuotable) {
          const currentStatus = String(current.status || 'available').toLowerCase();
          if (currentStatus !== 'available') {
            const alts = alternatives(cats, current, { limit: 3, excludeStocks: await rejectedStocksFor(i.conversationId) });
            const note = currentStatus === 'sold'
              ? `${carTitle(current)} is SOLD. Do not quote its old price as a current offer. Offer only these verified available alternatives: ${alts.map((c: any) => carTitle(c)).join('; ') || 'none'}.`
              : `${carTitle(current)} is ${currentStatus === 'reserved' ? 'currently reserved' : 'not confirmed as available'}. Do not quote it as available or offer its photo as an available unit. Offer only these verified alternatives: ${alts.map((c: any) => carTitle(c)).join('; ') || 'none'}.`;
            if (isHardcodedLang(lang) && !isNegotiationQuestion(i.words) && currentStatus === 'sold') {
              return { text: soldVehicleReply(current, alts, lang), lang, model: AI_MODEL, vehicleId: null, photoPlan, allowedNames: alts.map((c: any) => carTitle(c)), needsStaff: null };
            }
            vehicleFactNote = ` ${note} Answer in ${languageName(lang)} in 1-2 short sentences.`;
          } else {
          const alts = alternatives(cats, current, { limit: 3, excludeStocks: await rejectedStocksFor(i.conversationId) });
          const brief=vIntent==='price' && current.price_usd && !/mileage|engine|details|specs|year|color|colour|transmission/i.test(i.words) ? shortPrice(current,lang) : '';
          const lines = brief || (vIntent === 'alternatives'
            ? (alternativeLines(alts, lang) || vehicleDetails(current, lang, { maxLines: 4 }))
            : vehicleDetails(current, lang, { maxLines: vIntent === 'price' ? 4 : 9 }));
          const allowed = [carTitle(current), ...alts.map((c: any) => carTitle(c))];
          if (isHardcodedLang(lang) && !isNegotiationQuestion(i.words)) {
            return { text: lines, lang, model: AI_MODEL, vehicleId: Number(current.id) || null, photoPlan, allowedNames: allowed, needsStaff: null };
          }
          // Other languages: hand the model exactly these facts (it must not invent or translate identifiers).
          const alternativeFacts = vIntent === 'alternatives' && alts.length
            ? `. Real alternatives: ${alts.map((c: any) => `${carTitle(c)}${Number(c.price_usd) > 0 ? ` $${Number(c.price_usd).toLocaleString()}` : ''}`).join('; ')}`
            : '';
          vehicleFactNote = ` The customer asked about the vehicle this conversation is about. Use ONLY these real fields (skip blanks, never invent): ${vehicleDetails(current, 'en', { maxLines: 9 }).split('\n').slice(1).join(' | ')}${alternativeFacts}. Answer in ${languageName(lang)} in a short sales style and offer the next step.`;
          }
        } else if (!current && !referralContext.referral && !named) {
          // Nothing to resolve from: ONE concise clarification, not a vague hold.
          if (isHardcodedLang(lang) && !isNegotiationQuestion(i.words)) return { text: clarifyVehicle(lang), lang, model: AI_MODEL, vehicleId: null, photoPlan, allowedNames: [], needsStaff: null };
          vehicleFactNote = ` The customer asked about a vehicle but we cannot tell which one. Ask ONE short question in ${languageName(lang)}: which model or price they mean.`;
        }
      }
    } catch { /* fall through to the normal path */ }
  }
  // Inventory questions ("Do you have cars?", "Gaari ma haysa?", "Any Toyota?", "SUV?", "cars under
  // $7000") are answered from the AI Catalog - never with the hold line. The count and the cars come
  // from the catalog rows, so nothing can be invented.
  if (i.words && !photoPlan && !isFxQuestion(i.words) && !isNegotiationQuestion(i.words)) {
    try {
      const cars: any[] = await loadAiCars();
      const knownBrands = [...new Set(cars.map((c: any) => String(c.brand || '')).filter(Boolean))];
      let inv = inventoryIntent(i.words, knownBrands);
      if (inv && inv.kind === 'brand' && inv.maxPrice == null) { const priorBudget = budgetRange(i.words) || budgetRange(recent); if (priorBudget) inv = { ...inv, ...priorBudget }; }
      let invText = i.words;
      const justSentRef = /\b(?:this|that|the)\s+(?:one|car|motorcycle|motorbike|bike|vehicle|unit)\b|\b(?:just|already)\s+(?:sent|send|shared|posted|showed)\b/i.test(i.words);
      if (justSentRef) {
        const priorInv = inventoryIntent(recent, knownBrands);
        if (priorInv && priorInv.kind !== 'list' && priorInv.kind !== 'exists') { inv = priorInv; invText = recent; }
      }
      const cleanQuery = stripSpecFields(String(invText || ''));
      if (inv) {
        let matched = filterInventory(cars as any, inv);
        /*
          Nov 7 live failure: "Yamaha Mt09" listed every Yamaha (R1 included) and sent no photos.
          When the message also names a MODEL, keep only that model and (if given) the requested YEAR.
          If that exact year is not in stock, NEVER present other model years as matching.
        */
        let modelPhotos: any = null;
        if (inv.kind === 'brand' && matched.length > 1) {
          const modelUnits = narrowToNamedModel(matched, invText);
          const sameNamedModel = modelUnits.length > 0 && modelUnits.length === matched.length && sameModel(modelUnits);
          // Dec 22: narrowing is real when narrowToNamedModel returned a smaller named subset, even if
          // the family contains variants ("Toyota Corolla" + "Corolla EX") that are not identical.
          const narrowedByNamedModel = modelUnits.length > 0 && modelUnits.length < matched.length;
          if (narrowedByNamedModel || namedSpecificModel(matched, modelUnits) || sameNamedModel) {
            const requestedYears = [...new Set([...yearsIn(i.words), ...(invText === i.words ? [] : yearsIn(invText))])];
            const targetYears = requestedYears.length ? requestedYears : yearsIn(recent);
            if (targetYears.length) {
              const exactYear = modelUnits.filter((v: any) => targetYears.includes(Number(v.model_year)));
              if (!exactYear.length) {
                const title = [inv.brand, modelUnits[0]?.model].filter(Boolean).join(' ');
                const wanted = targetYears.join('/');
                const altFacts = modelUnits.slice(0, 3).map((v: any) => `${carTitle(v)}${v.price_usd ? ` - $${Number(v.price_usd).toLocaleString('en-US')}` : ''}${v.stock_no ? ` (stock ${v.stock_no})` : ''}`).join('; ');
                const note = ` IMPORTANT: the customer asked for a ${wanted} ${title}. There is NO ${wanted} ${title} in the available AI catalog. Do NOT say that exact year/model is available and do NOT present a different model year as if it matches. Acknowledge the exact ${wanted} request, say honestly that this exact year is not currently listed, then offer ONLY these real verified alternatives (different years): ${altFacts}. Ask if they would consider one of these. Reply in ${languageName(lang)}.`;
                const phrased = await salesReply(text, i.conversationId, photoPlan, { note: welcomeNote(i) + referralNote(referralContext) + note + playbook.note + awareness + String(i.testNote || '') + ` ${policyText}`, staffAnswer: playbook.refs[0]?.a });
                return { usedSalesModel:true, text: String(phrased || ''), lang, model: AI_MODEL, vehicleId: null, photoPlan, allowedNames: modelUnits.slice(0, 3).map((v: any) => carTitle(v)), needsStaff: null };
              }
              matched = exactYear;
            } else {
              matched = modelUnits;
            }
            if (matched.length === 1 && i.conversationId) await setCurrentCar(Number(i.conversationId), Number(matched[0].id), 'match').catch(() => {});
            if (!i.dryRun && i.conversationId) modelPhotos = await planPhotosForVehicles(Number(i.conversationId), matched).catch(() => null);
          }
        }
        /*
          Brief items 58/73: a named brand/model we do not stock is a SOURCING request, not an
          availability answer. Queue it once per chat so a human can source it and mark it done.
        */
        /*
          Dec 22 live failures: a pasted listing title was cut into nonsense "missing models"
          ("BMW Manufacturer Brilliance Manufacturing Date June ..."). Only a short, direct
          inventory question can name a missing model - never a long prose message or a listing.
        */
        const proseLike = cleanQuery.length > 140 || cleanQuery.split(/\s+/).filter(Boolean).length > 18;
        const missingRaw = inv.kind === 'brand' && !proseLike && !isListingPaste(invText) ? unexplainedTokens(cleanQuery, matched as any) : [];
        let missingModel = missingRaw.filter((t: string) => !/^(?:motorcycles?|motorbikes?|bikes?|scooters?|mopeds?|cars?|vehicles?|vans?|trucks?|suvs?|sedans?|tricycles?)$/i.test(t))
          // Specs (300cc), currency words and filler are not model names (Dec 21 live failures).
          .filter((t: string) => !/^\d+(?:\.\d+)?(?:cc|ccm|hp|kw|kms?|kg|mm|cm|mi|miles?|litres?|liters?|cylinders?|gears?|seats?|seater|doors?|v)$/i.test(t) && !/^(?:usd|us|dollars?|euros?|gbp|aed|sar|naira|cedi|rand|possible|find|near|same|pricing|priced)$/i.test(t));
        if (!missingModel.length && inv.kind === 'brand') {
          const mm = /\b([a-z]{1,5})[\s-]?(\d{2,4}[a-z]?)\b/i.exec(cleanQuery);
          const num = mm ? Number(String(mm[2]).replace(/\D/g, '')) : 0;
          if (mm && !(num >= 1980 && num <= 2035) && !/^(?:need|want|have|looking|under|over|from|for|with|than|more|less|the)$/i.test(mm[1])) {
            // Never call a model missing when a matched row already spells it out (live: GTR1400 was
            // split into 'Gtr 1400' and answered with 'we don't have ...' while the very next line listed it).
            const phrase = (mm[1] + mm[2]).toLowerCase();
            const matchedHay = matched.map((v: any) => `${v.brand || ''} ${v.model || ''} ${v.trim_name || ''}`.toLowerCase().replace(/[^a-z0-9]/g, '')).join(' ');
            if (!matchedHay.includes(phrase)) missingModel = [mm[1] + ' ' + mm[2]];
          }
        }
        if (missingModel.length && matched.length && inv.brand && lang === 'en') {
          const wanted = (inv.brand || '') + ' ' + missingModel.map((x: string) => x.charAt(0).toUpperCase() + x.slice(1)).join(' ');
          await createTask({ type: 'sourcing', conversationId: Number(i.conversationId) || null, priority: 4, reason: `customer asked for ${wanted} - not in the current AI catalogue` }).catch(() => {});
          const bikeLike = !inv.category && missingModel.some((x: string) => { const n = Number(String(x).replace(/\D/g, '')); return n >= 50 && n <= 1800; });
          const altMatched = bikeLike ? (matched.filter((c: any) => String(c.category || '') === 'motorcycle').length ? matched.filter((c: any) => String(c.category || '') === 'motorcycle') : matched) : matched;
          const lines = altMatched.slice(0, 3).map((v: any) => `- ${carTitle(v)}${money(v.price_usd) ? ` - ${money(v.price_usd)}` : ''}${v.stock_no ? ` (${v.stock_no})` : ''}`).join('\n');
          const range = inv.minPrice != null && inv.maxPrice != null ? ` between ${Number(inv.minPrice).toLocaleString('en-US')} and ${Number(inv.maxPrice).toLocaleString('en-US')}` : inv.maxPrice != null ? ` under ${Number(inv.maxPrice).toLocaleString('en-US')}` : '';
          const text = matched.length
            ? `We don't currently have a ${wanted} in stock.${range ? ` In your budget${range}, we have these ${inv.brand} options:` : ` Here are some ${inv.brand} options we have:`}\n${lines}\n\nWould you like details or photos of one of these?`
            : `We don't currently have a ${wanted} in stock${range ? ` and no other ${inv.brand} in that budget` : ''}. Tell me your budget or another model and I will check the current stock.`;
          return { text, lang, model: AI_MODEL, vehicleId: null, photoPlan, allowedNames: altMatched.slice(0, 3).map((c: any) => carTitle(c)), needsStaff: null };
        }
        if (!matched.length && inv.kind === 'brand' && inv.brand) {
          await createTask({ type: 'sourcing', conversationId: Number(i.conversationId) || null, priority: 4, reason: `customer asked for ${inv.brand} - not in the current AI catalogue` }).catch(() => {});
        }
        if (!matched.length && inv.bodyType) {
          await createTask({ type: 'sourcing', conversationId: Number(i.conversationId) || null, priority: 4, reason: `customer asked for a ${inv.bodyType} - none in the current AI catalogue` }).catch(() => {});
        }
        const names = (matched.length ? matched : cars).slice(0, 8).map((v: any) => carTitle(v));
        if (isHardcodedLang(lang) && !isNegotiationQuestion(i.words)) {
          if (modelPhotos) {
            const lines = matched.slice(0, 3).map((v: any) => `- ${carTitle(v)}${money(v.price_usd) ? ` - ${money(v.price_usd)}` : ''}${v.stock_no ? ` (${v.stock_no})` : ''}`);
            const sending = MODEL_PHOTOS[lang as keyof typeof MODEL_PHOTOS] || MODEL_PHOTOS.en;
            return { text: `${sending.head}\n${lines.join('\n')}\n${sending.tail}`, lang, model: AI_MODEL, vehicleId: Number(modelPhotos.vehicleId) || null, photoPlan: modelPhotos, allowedNames: names, needsStaff: null };
          }
          const ans = inventoryAnswer(inv, matched, lang, { totalAi: cars.length });
          return { text: ans.text, lang, model: AI_MODEL, vehicleId: null, photoPlan, allowedNames: names, needsStaff: ans.needsStaff ? 'No AI inventory enabled' : null };
        }
        // Any other language: let the model phrase the SAME facts in the customer's language.
        const show = (matched.length ? matched : cars).slice(0, 3).map((v: any) => `${carTitle(v)}${v.price_usd ? ` - $${Number(v.price_usd).toLocaleString()}` : ''}${v.stock_no ? ` (${v.stock_no})` : ''}`);
        const factNote = ` The customer asked about our inventory. Use ONLY these facts: ${matched.length || cars.length} vehicles match, ${cars.length} vehicles are enabled in total. Options: ${show.join('; ') || 'none'}.${modelPhotos ? ' The exact photos of these units are being sent right after your text - say so briefly.' : ''}${!matched.length && inv.bodyType ? ` We have NO ${inv.bodyType} listed: say so honestly and offer to source one.` : ''} Answer in ${languageName(lang)} in 1-2 short sentences and do not invent vehicles, prices or counts.${matched.length ? '' : ' If nothing matches, say so honestly and offer another brand.'}${signalNote ? ` ${signalNote}` : ''} ${policyText}`;
        const phrased = await salesReply(text, i.conversationId, modelPhotos || photoPlan, { note: welcomeNote(i) + referralNote(referralContext) + factNote + playbook.note + awareness + String(i.testNote || '') + ` Reply in ${languageName(lang)}.`, staffAnswer: playbook.refs[0]?.a });
        return { usedSalesModel:true, text: String(phrased || ''), lang, model: AI_MODEL, vehicleId: modelPhotos?.vehicleId || null, photoPlan: modelPhotos || photoPlan, allowedNames: names, needsStaff: (!cars.length) ? 'No AI inventory enabled' : null };
      } else if (!inv && i.conversationId != null && !vehicleIntent(i.words)) {
        /*
          Dec 22 live failure: "I want the 2018 MT_09" hit the LLM, which produced the right price
          but the amount guard held it ("Let me confirm that for you."). A model-only query has no
          brand word at all, so inventoryIntent returns null. Resolve it directly from the live AI
          catalog when matchVehicles is confident about ONE unit.
        */
        const dm = matchVehicles(cleanQuery, cars as any);
        // Require real model-name evidence: a lone token inside a longer model ("plus" in Eado PLUS)
        // must never turn ordinary chat into a vehicle match (Dec 22 live wrong-car reply).
        if (dm.kind === 'one' && dm.vehicle && dm.strongName) {
          const v: any = cars.find((c: any) => Number(c.id) === Number(dm.vehicle!.id)) || dm.vehicle;
          if (i.conversationId) await setCurrentCar(Number(i.conversationId), Number(v.id), 'match').catch(() => {});
          if (isHardcodedLang(lang)) {
            return { text: vehicleDetails(v, lang, { maxLines: 9 }), lang, model: AI_MODEL, vehicleId: Number(v.id) || null, photoPlan, allowedNames: [carTitle(v)], needsStaff: null };
          }
          const oneFacts = ` The customer named this exact vehicle: ${carTitle(v)}${money(v.price_usd) ? ` - ${money(v.price_usd)}` : ''} (stock ${v.stock_no || ''}). Use ONLY these verified fields: ${vehicleDetails(v, 'en', { maxLines: 9 }).split('\n').slice(1).join(' | ')}. Answer in ${languageName(lang)} in 1-2 short sentences and offer the next step (photos, details or a shipping quote).`;
          const phrasedOne = await salesReply(text, i.conversationId, photoPlan, { note: welcomeNote(i) + referralNote(referralContext) + oneFacts + playbook.note + awareness + ` ${policyText}`, staffAnswer: playbook.refs[0]?.a });
          return { usedSalesModel:true, text: String(phrasedOne || ''), lang, model: AI_MODEL, vehicleId: Number(v.id) || null, photoPlan, allowedNames: [carTitle(v)], needsStaff: null };
        }
      }
    } catch { /* any lookup problem falls through to the normal (or hold) path */ }
  }
  const reply = await salesReply(text, i.conversationId, photoPlan, { note: welcomeNote(i) + referralNote(referralContext) + mediaNote + vehicleFactNote + playbook.note + awareness + String(i.testNote || '') + (signalNote ? ` ${signalNote}` : '') + ` ${policyText}` + ` Reply in ${languageName(lang)}. Always answer in the customer's own language (the language of their latest message); for a very short "ok"/"yes"/emoji message keep the language already used in this conversation. Never translate stock numbers, prices or URLs.`, staffAnswer: playbook.refs[0]?.a });
  // Part 9: the cars this reply is allowed to remember (used by the invented-history guard).
  const referralHintVehicle = referralHint && (referralHint.brand || referralHint.model)
    ? [{ model_year: referralHint.year || null, brand: referralHint.brand || null, model: referralHint.model || null }]
    : [];
  const allowedNames = await allowedVehicleNames(text, i.conversationId, i.referralVehicle ? [i.referralVehicle, ...referralHintVehicle] : referralHintVehicle).catch(() => []);
  /*
    Hold ONLY when the composed reply is empty or quotes a money amount that no verified source
    contains. Before, every question without a matched car name was thrown away and replaced by
    "Let me confirm that for you." (66 times in the Nov 6 dump, incl. "Where are you located?").
    The model has the business policy, approved knowledge and staff answers - let it answer, and just
    flag the chat (without silencing it) when it says the team will confirm.
  */
  const wantsAnswer = !!i.words && (isQuestion(i.words) || isRequest(i.words));
  const grounded = allowedNames.length > 0 || !shouldHold({ grounded: false, question: isQuestion(i.words || ''), request: isRequest(i.words || '') });
  const knowledgeText = await import('./knowledge').then(k => k.activeKnowledge(12, text)).then((xs: any[]) => xs.map(x => x.content).join(' ')).catch(() => '');
  const facts = await import('./ai').then(a => a.buildFacts(text, '', i.conversationId)).catch(() => ({}));
  const activeAdText = await import('./ad-campaigns').then(m => m.recentActiveAdContext(8)).then((xs: any[]) => JSON.stringify(xs)).catch(() => '');
  const fxVerifiedText = await import('./fx-rates').then(m => m.fxContextForSales()).catch(() => '');
  // Vehicle amounts are checked against specific units by the common review gate.
  const hold = decideHold({
    reply: String(reply || ''), wantsAnswer, grounded,
    verified: [policyText, knowledgeText, vehicleFactNote, JSON.stringify(facts || {}), activeAdText, fxVerifiedText],
  });
  let needsStaff: string | null = null;
  if (hold.hold) needsStaff = hold.flag;
  else if (hold.flag && i.conversationId && !i.dryRun) await flagForStaff(Number(i.conversationId), hold.flag).catch(() => {});
  return { usedSalesModel:true, text: String(reply || ''), lang, model: AI_MODEL, vehicleId: photoPlan?.vehicleId || null, photoPlan, allowedNames, needsStaff };
}

/** Part 4: the customer sent a photo/voice note/document we cannot see or hear ourselves. */
async function mediaClarificationNote() {
  try {
    const cars = (await loadAiCars(6)).slice(0, 6).map(v => carTitle(v as any)).filter(Boolean);
    return ` The customer sent a photo/voice note/document that you cannot see or hear. Never claim to see it. Reply in one short line asking for the advertisement link or a short text description of the vehicle${cars.length ? ` (if useful, mention real current examples: ${cars.slice(0, 3).join(', ')})` : ''}. A colleague will also take a look. Do not ask "Which vehicle?" when a referral already names a model.`;
  } catch {
    return ' The customer sent a photo/voice note/document that you cannot see or hear. Never claim to see it. Reply in one short line asking for the advertisement link or a short text description, and say a colleague will also take a look. Do not ask "Which vehicle?" when a referral already names a model.';
  }
}
