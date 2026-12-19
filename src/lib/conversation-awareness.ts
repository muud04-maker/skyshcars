/*
  Deterministic conversation awareness: emotional tone and repetition control.
  It supplements the language model; it never invents facts or diagnoses a customer.
*/
export type CustomerEmotion='neutral'|'frustrated'|'urgent'|'confused'|'appreciative';

const normalize=(value:unknown)=>String(value??'').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
const words=(value:unknown)=>new Set(normalize(value).split(' ').filter(x=>x.length>=3));

export function messageSimilarity(a:unknown,b:unknown){
  const A=words(a),B=words(b);
  if(!A.size||!B.size)return normalize(a)&&normalize(a)===normalize(b)?1:0;
  let hit=0;for(const token of A)if(B.has(token))hit++;
  return hit/(A.size+B.size-hit);
}

export function detectCustomerEmotion(latest:unknown,recent:string[]=[]):{emotion:CustomerEmotion;signals:string[]}{
  const text=normalize(latest);
  const repeated=recent.slice(-3).some(x=>messageSimilarity(x,latest)>=0.78);
  const signals:string[]=[];
  if(repeated)signals.push('customer repeated the same request');
  if(/\b(angry|annoyed|frustrat|ridiculous|bad service|useless|nonsense|stop repeating|already (said|told)|same answer)\b/.test(text))signals.push('frustration language');
  if(/([!?]{2,}|[?!][?!])/.test(String(latest||'')))signals.push('strong punctuation');
  if(/\b(now|today|urgent|immediately|asap|right away|quickly|hurry)\b/.test(text))signals.push('urgency language');
  if(/\b(confus|don t understand|do not understand|meaning|what does|explain|which one|not clear|unclear)\b/.test(text))signals.push('confusion language');
  if(/\b(thank|thanks|appreciate|helpful|good service|perfect)\b/.test(text))signals.push('appreciation language');
  let emotion:CustomerEmotion='neutral';
  if(signals.includes('frustration language')||repeated||signals.includes('strong punctuation'))emotion='frustrated';
  else if(signals.includes('urgency language'))emotion='urgent';
  else if(signals.includes('confusion language'))emotion='confused';
  else if(signals.includes('appreciation language'))emotion='appreciative';
  return {emotion,signals:signals.slice(0,4)};
}

export function awarenessNote(latest:unknown,recentCustomer:string[],recentAi:string[]){
  const detected=detectCustomerEmotion(latest,recentCustomer);
  const parts:string[]=[];
  if(detected.emotion==='frustrated')parts.push('The customer appears frustrated or has repeated the request. Acknowledge this briefly ONCE, answer the exact latest concern, and do not repeat the previous full answer.');
  if(detected.emotion==='urgent')parts.push('The customer indicates urgency. Be concise and give the immediate next step without claiming a delivery date.');
  if(detected.emotion==='confused')parts.push('The customer appears confused. Use simpler wording and explain one thing at a time; do not dump another long list.');
  if(detected.emotion==='appreciative')parts.push('The customer is appreciative. Respond warmly in one short sentence and continue the helpful next step without overdoing it.');
  if(recentAi.length)parts.push('Recent assistant replies already sent (do not repeat them; continue with only new information or a different useful next step): '+recentAi.slice(-3).map(x=>JSON.stringify(String(x).slice(0,500))).join(' | '));
  parts.push('Infer emotion only from recorded wording; never claim to know private feelings, identity, disability or mental state.');
  return parts.join(' ');
}

export function repeatedReply(candidate:string,recentAi:string[]){
  const c=normalize(candidate);if(!c||!recentAi.length)return false;
  return recentAi.slice(-4).some(previous=>{
    const p=normalize(previous);if(!p)return false;
    return c===p||messageSimilarity(c,p)>=0.9;
  });
}

export function repetitionEscalation(lang:string){
  if(lang==='so')return 'Waan arkaa in jawaabtu soo noqnoqotay. Waxaan fariintan u gudbinayaa xubnaha kooxda si qof ayaa si sax ah wax ugaaga jawaabo.';
  if(lang==='ar')return '\u0623\u0631\u0649 \u0623\u0646 \u0627\u0644\u0625\u062c\u0627\u0628\u0629 \u062a\u0643\u0631\u0631\u062a. \u0633\u0623\u062d\u0648\u0644 \u0627\u0644\u0645\u062d\u0627\u062f\u062b\u0629 \u0625\u0644\u0649 \u0641\u0631\u064a\u0642\u0646\u0627 \u0644\u064a\u0631\u0627\u062c\u0639\u0647\u0627 \u0648\u064a\u0631\u062f \u0639\u0644\u064a\u0643 \u0628\u062f\u0642\u0629.';
  if(lang==='zh')return '\u6211\u770b\u5230\u8fd9\u4e2a\u56de\u7b54\u91cd\u590d\u4e86\uff0c\u6211\u5df2\u7ecf\u628a\u8fd9\u6bb5\u5bf9\u8bdd\u8f6c\u4ea4\u7ed9\u4eba\u5de5\u56e2\u961f\u68c0\u67e5\u5e76\u7ed9\u60a8\u51c6\u786e\u7684\u56de\u590d\u3002';
  return 'I see this answer is repeating. I am passing the conversation to a teammate so a person can review it and give you an accurate answer.';
}
