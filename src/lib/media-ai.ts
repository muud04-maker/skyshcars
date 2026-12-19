/*
  Media intelligence.
  The owner confirmed that the DeepSeek API account provides image and audio endpoints.
  DeepSeek remains the only configured provider. The same key is reused unless a dedicated
  MEDIA_AI_API_KEY is supplied, and model names remain configurable so a future model rename
  does not require a code deployment.
*/
const DEEPSEEK_KEY=()=>String(process.env.DEEPSEEK_API_KEY||'').trim();
const API_KEY=()=>String(process.env.MEDIA_AI_API_KEY||process.env.OPENAI_API_KEY||DEEPSEEK_KEY()||'').trim();
const BASE=()=>String(
  process.env.MEDIA_AI_BASE_URL||
  process.env.DEEPSEEK_MEDIA_BASE_URL||
  (DEEPSEEK_KEY()&&!process.env.MEDIA_AI_API_KEY&&!process.env.OPENAI_API_KEY
    ? 'https://api.deepseek.com'
    : 'https://api.openai.com/v1')
).replace(/\/$/,'');
const VISION_MODEL=()=>String(
  process.env.MEDIA_AI_VISION_MODEL||
  process.env.DEEPSEEK_VISION_MODEL||
  process.env.DEEPSEEK_MEDIA_VISION_MODEL||
  (DEEPSEEK_KEY()&&!process.env.MEDIA_AI_API_KEY&&!process.env.OPENAI_API_KEY?'deepseek-chat':'gpt-4.1-mini')
).trim();
const TRANSCRIPTION_MODEL=()=>String(
  process.env.MEDIA_AI_TRANSCRIPTION_MODEL||
  process.env.DEEPSEEK_TRANSCRIPTION_MODEL||
  process.env.DEEPSEEK_AUDIO_MODEL||
  (DEEPSEEK_KEY()&&!process.env.MEDIA_AI_API_KEY&&!process.env.OPENAI_API_KEY?'deepseek-audio':'whisper-1')
).trim();

export function mediaAiConfigured(){return !!API_KEY();}
export function mediaAiConfigSummary(){
  return {
    configured:mediaAiConfigured(),
    provider:DEEPSEEK_KEY()&&!process.env.MEDIA_AI_API_KEY&&!process.env.OPENAI_API_KEY?'deepseek':'openai-compatible',
    base:process.env.MEDIA_AI_BASE_URL||process.env.DEEPSEEK_MEDIA_BASE_URL||(DEEPSEEK_KEY()?'https://api.deepseek.com':'https://api.openai.com/v1'),
    visionModel:VISION_MODEL(),
    transcriptionModel:TRANSCRIPTION_MODEL(),
  };
}

export async function transcribeAudio(data:Buffer,mimeType:string){
  if(!mediaAiConfigured()) return null;
  const form=new FormData();
  const ext=mimeType.includes('ogg')?'ogg':mimeType.includes('mp4')?'m4a':mimeType.includes('mpeg')?'mp3':'bin';
  const bytes=new Uint8Array(new ArrayBuffer(data.byteLength));
  bytes.set(data);
  form.append('file',new Blob([bytes.buffer],{type:mimeType||'application/octet-stream'}),`voice.${ext}`);
  form.append('model',TRANSCRIPTION_MODEL());
  const r=await fetch(`${BASE()}/audio/transcriptions`,{method:'POST',headers:{Authorization:`Bearer ${API_KEY()}`},body:form,signal:AbortSignal.timeout(35000)});
  if(!r.ok) throw new Error(`Transcription HTTP ${r.status}: ${(await r.text()).slice(0,500)}`);
  const j:any=await r.json();
  const text=String(j.text||'').trim();
  return text||null;
}

export async function describeImage(data:Buffer,mimeType:string){
  if(!mediaAiConfigured()) return null;
  const b64=data.toString('base64');
  const model=VISION_MODEL();
  const body={model,temperature:0,max_tokens:500,messages:[{role:'user',content:[
    {type:'text',text:'Analyze only what is visibly present in this customer-sent image. Transcribe all readable text, prices, names, stock numbers and specifications. Describe visible vehicle type, colour, apparent damage, dashboard readings or machinery. Clearly separate visible facts from uncertain identification. Never guess an exact make, model, year, price, condition or identity unless visibly supported.'},
    {type:'image_url',image_url:{url:`data:${mimeType||'image/jpeg'};base64,${b64}`}}
  ]}],stream:false};
  const r=await fetch(`${BASE()}/chat/completions`,{method:'POST',headers:{Authorization:`Bearer ${API_KEY()}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(35000)});
  if(!r.ok) throw new Error(`Vision HTTP ${r.status}: ${(await r.text()).slice(0,500)}`);
  const j:any=await r.json();
  const text=String(j.choices?.[0]?.message?.content||'').trim();
  return text||null;
}
