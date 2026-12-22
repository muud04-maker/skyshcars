import { detectRequestedYearMismatch } from '../automatic-supervision-rules';
import { carTitle } from './vehicle-answer';
import { amountsIn } from './answer-guard';
import { isNegotiationQuestion } from '../negotiation-policy';
import type { AiCar } from '../ai-catalog';
import type { BusinessPolicy } from '../business-policy';
import type { ComposeOut } from './engine-core';

const freight=/shipping|freight|livraison|transport|expédition|الشحن|运费|rarista|usafirishaji/i;
const stockRequest=/(?:send|provide|share|tell|give|what is|which|envoyez|donnez|indiquez|أرسل|اذكر|提供|发送|soo dir)[^.!?\n]{0,48}(?:stock\s*(?:number|no\b|#|code)|numéro de stock|رقم المخزون|车源编号)/i;
const paymentRisk=/\b(?:payment (?:received|confirmed)|we received (?:your )?payment|send (?:the )?(?:deposit|payment) to|pay (?:us )?directly|reserved for you|paiement reçu|versez un acompte)\b|تم استلام الدفع|已收到付款/i;
const norm=(s:unknown)=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function inspectTurn(d:ComposeOut, words:string, cars:AiCar[], focus:number, policy:BusinessPolicy, priorFinal?:number, budgetUsd?:number) {
  const issues=new Set<string>();
  const byStock=new Map(cars.map(v=>[String(v.stock_no).toUpperCase(),v]));
  const focused=cars.find(v=>v.id===focus);
  const ids=new Set<number>();
  if(stockRequest.test(d.text)) issues.add('stock_request');
  if(paymentRisk.test(d.text)) issues.add('payment_or_reservation');
  if(d.vehicleId && !cars.some(v=>v.id===Number(d.vehicleId))) issues.add('unit_unavailable');
  if(d.photoPlan?.status==='sending'){
    for(const plan of [d.photoPlan,...(d.photoPlan.more||[])]){
      const unit=cars.find(v=>v.id===Number(plan.vehicleId));
      if(!unit || !unit.exact_photo_count || (plan.stockNo && plan.stockNo!==unit.stock_no)) issues.add('photo_mismatch');
      if(unit) ids.add(unit.id);
    }
    if(/\b(motorcycle|motorbike|moto)\b/i.test(words) && !/\bcar\b/i.test(words) &&
      [...ids].some(id=>cars.find(v=>v.id===id)?.category==='car')) issues.add('photo_mismatch');
  }
  let previous:AiCar|undefined;
  const knownBudget=Number(budgetUsd||0);
  let finalOffer=0;
  for(const line of d.text.split(/\n|(?<=[.!?])\s+|\s+(?:and|et)\s+(?=(?:the |la |le )?20\d\d\s)/i)){
    const prices=amountsIn(line.replace(/(\$[\d,]+)\s*[-–—]\s*(?=\d)/g,'$1 to $$')).map(Number);
    const codes=[...new Set(line.toUpperCase().match(/\bA\d{3,}\b/g)||[])];
    const codeUnit=codes.length===1 ? byStock.get(codes[0]) : undefined;
    const label=' '+norm(line)+' ';
    const named=cars.filter(v=>v.model && label.includes(' '+norm(carTitle(v))+' '));
    // A stock code may be the only unique part when another unit shares the same short title and this one has a trim suffix.
    // If the line names this code unit by year/brand/model, keep it in the candidate set instead of calling it a conflict.
    if(codeUnit && !named.includes(codeUnit)){
      const shortName=norm([codeUnit.model_year,codeUnit.brand,codeUnit.model].filter(Boolean).join(' '));
      if(shortName && label.includes(' '+shortName+' ')) named.push(codeUnit);
    }
    const models=named.length?named:cars.filter(v=>v.model && norm(v.model).length>=2 && label.includes(' '+norm(v.model)+' '));
    const explicit=codeUnit || (models.length===1 ? models[0] : undefined);
    // Legitimate multi-vehicle ad replies list several catalog units with their own prices.
    // Accept them only when each clause names one candidate year/model whose price matches.
    let multiOffer=false;
    if(!codeUnit && models.length>1 && prices.length){
      const covered=new Set<number>();
      for(const clause of line.split(/;|,\s+|\s+(?:and|et|na|wa|y|e|و)\s+/i)){
        const cp=amountsIn(clause).map(Number); if(!cp.length) continue;
        let cm=models.filter(v=>norm(clause).includes(norm(v.model)) || (v.brand && norm(clause).includes(norm(v.brand))));
        if(cm.length>1){ const years=[...String(clause).matchAll(/\b(19[89]\d|20[0-3]\d)\b/g)].map(x=>Number(x[1])); cm=cm.filter(v=>v.model_year!=null && years.includes(Number(v.model_year))); }
        if(cm.length===1 && cm[0].price_usd && cp.every(p=>p===Number(cm[0].price_usd))) covered.add(Number(cm[0].id));
      }
      multiOffer=covered.size>=2 && prices.every(p=>models.some(v=>Number(v.price_usd)===p));
    }
    if(prices.length && !codeUnit && models.length>1 && !models.some(v=>v.id===focus) && !multiOffer) issues.add('ambiguous_vehicle');
    if(prices.length && codeUnit && models.length && !models.includes(codeUnit)) issues.add('identity_conflict');
    if(explicit){ previous=explicit; ids.add(explicit.id); }
    if(!prices.length) continue;
    if(focused && explicit && explicit.id!==focus && /^(?:how much|price|what(?:'s| is) the price)\??$/i.test(words.trim()) && !d.text.includes('\n') && !/alternativ|other option/i.test(line)) issues.add('unexpected_vehicle');
    if(codes.length && !codeUnit && !multiOffer) issues.add('unknown_stock');
    if(codeUnit && named.length && !named.includes(codeUnit)) issues.add('identity_conflict');
    if(multiOffer){ for(const v of models) ids.add(Number(v.id)); continue; }
    const unit=explicit || previous || focused;
    if(unit) ids.add(unit.id);
    const s=policy.shipping;
    const ranges=unit?.category==='motorcycle'?[s.motorcycle_min,s.motorcycle_max]:
      unit?.category==='car'?[s.car_min,s.car_max]:[s.motorcycle_min,s.motorcycle_max,s.car_min,s.car_max];
    // A sentence may combine the already-agreed unit price with a separate freight estimate.
    // Do not let the word shipping make that prior final price look like an unauthorized amount.
    const hasFreightEstimate=freight.test(line)&&prices.some(p=>ranges.includes(p));
    const totalBase=(priorFinal||unit?.price_usd||0);
    const totalCue=/\b(?:total|all[- ]in|combined|altogether|roughly|approximately|around|about)\b/i.test(line);
    const totalLo=totalBase+Math.min(...ranges)-100, totalHi=totalBase+Math.max(...ranges)+100;
    for(const price of prices){
      if(/\b(deposit|down payment|acompte|refund)\b|定金|عربون/i.test(line)){issues.add('payment_or_reservation');continue;}
      if(freight.test(line) && ranges.includes(price) && !/\b(vehicle price|bike price|car price)\b/i.test(line)) continue;
      if(/\b(budget|your offer)\b/i.test(line) && (amountsIn(words).includes(String(price)) || knownBudget===price) && !/\b(price|sell|costs?)\b/i.test(line)) continue;
      if(!unit || !unit.price_usd){issues.add('unbound_price');continue;}
      if(price===unit.price_usd) continue;
      if(totalCue&&hasFreightEstimate&&totalBase>0&&price>=totalLo&&price<=totalHi) continue;
      if(price===100 && /discount|remise|reduction/i.test(line) && isNegotiationQuestion(words) && !priorFinal && prices.includes(unit.price_usd-100)) continue;
      if((isNegotiationQuestion(words)||priorFinal===price) && unit.id===focus && price>=unit.price_usd-100 && price<unit.price_usd &&
        (!priorFinal || price===priorFinal) && (!finalOffer || price===finalOffer) &&
        (!freight.test(line) || (hasFreightEstimate && price>Math.max(...ranges)))){
        finalOffer=price; continue;
      }
      issues.add('price_mismatch');
    }
  }
  // A reply that quotes the right price for the wrong model year is still wrong. Reuse the
  // existing post-send detector before sending, but only when the message names a vehicle and
  // clearly means a model year (currency amounts and budget wording are not years).
  const yearWords = String(words)
    .replace(/\$\s*(?:19[89]\d|20[0-3]\d)\b/g, ' ')
    .replace(/\b(?:budget|under|below|max(?:imum)?|up to|around)\b[^.!?\n]{0,16}\b(?:19[89]\d|20[0-3]\d)\b/gi, ' ');
  const normal = norm(yearWords);
  const namesVehicle = cars.some((v) =>
    (v.brand && normal.includes(norm(v.brand))) ||
    (v.model && norm(v.model).length >= 2 && normal.includes(norm(v.model))) ||
    (v.stock_no && String(words).toUpperCase().includes(String(v.stock_no).toUpperCase())));
  if (namesVehicle && detectRequestedYearMismatch(yearWords, d.text)) issues.add('vehicle_year_mismatch');
  return {issues:[...issues],ids:[...ids],finalOffer};
}
export function shortPrice(car:AiCar, lang:string) {
  const unit=carTitle(car), price='$'+Number(car.price_usd).toLocaleString('en-US');
  const next=Number(car.exact_photo_count)>0;
  const messages:Record<string,string>={
    en:`The ${unit} is ${price}. ${next?'Would you like to see the photos?':'Would you like the specifications?'}`,
    fr:`Le prix du modèle ${unit} est de ${price}. ${next?'Souhaitez-vous voir les photos ?':'Souhaitez-vous les caractéristiques ?'}`,
    so:`${unit} qiimihiisu waa ${price}. ${next?'Sawirrada ma kuu soo diraa?':'Faahfaahinta ma kuu soo diraa?'}`,
    ar:`سعر ${unit} هو ${price}. ${next?'هل تريد رؤية الصور؟':'هل تريد المواصفات؟'}`,
    zh:`${unit} 的价格是 ${price}。${next?'需要我发实拍照片吗？':'需要详细配置吗？'}`
  };
  return messages[lang] || '';
}
