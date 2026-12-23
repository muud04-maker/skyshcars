import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fs from 'node:fs';
import path from 'node:path';

export type QuotationPdfInput = {
  quoteRef: string; issued: string; validUntil: string;
  customerName: string; phone: string; destination: string;
  payment: string;
  price: number; shippingMin: number; shippingMax: number;
  vehicle: { id:number; stock_no?:string|null; model_year?:number|null; brand?:string|null; model?:string|null; engine?:string|null; color?:string|null; category?:string|null; url?:string; };
  photoUrl?: string | null;
};
const NAVY = rgb(0.043,0.106,0.17); const ORANGE=rgb(0.949,0.549,0); const GOLD=rgb(0.64,0.42,0); const PALE=rgb(1,0.953,0.855); const LIGHT=rgb(0.949,0.961,0.969); const MUTED=rgb(0.36,0.40,0.45); const WHITE=rgb(1,1,1);
const A=(s:any)=>String(s??'').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/•/g,'-').replace(/[^\x20-\x7E\u00a0-\u024f\u2010-\u2027]/g,' ').replace(/\s+/g,' ').trim();
function usd(n:number){return '$'+Number(n||0).toLocaleString('en-US');}
function dateText(s:string){return s;}
function wrap(s:string,font:PDFFont,size:number,max:number){const out:string[]=[]; for(const part of String(s??'').split(/\n/)){const para=A(part); let line=''; for(const w of para.split(' ')){const next=line?line+' '+w:w; if(font.widthOfTextAtSize(next,size)>max&&line){out.push(line);line=w;}else line=next;} if(line)out.push(line); if(!para.trim())out.push('');} return out;}
function drawWrapped(p:PDFPage,text:string,x:number,top:number,size:number,font:PDFFont,color:any,max:number,leading=size*1.35){let y=top; for(const line of wrap(text,font,size,max)){p.drawText(line,{x,y,size,font,color}); y-=leading;} return y;}
function labelValue(p:PDFPage,label:string,value:string,x:number,y:number,l:PDFFont,b:PDFFont){p.drawText(A(label),{x,y,size:7.5,font:l,color:MUTED}); p.drawText(A(value),{x,y:y-12,size:9,font:b,color:NAVY});}
function heading(title:string,p:PDFPage,y:number,f:PDFFont){p.drawText(A(title),{x:42,y,size:11,font:f,color:NAVY}); return y-16;}
export async function buildQuotationPdf(input: QuotationPdfInput):Promise<Uint8Array>{
  const doc=await PDFDocument.create();
  const font=await doc.embedFont(StandardFonts.Helvetica); const bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const page=doc.addPage([595.28,841.89]); const W=595.28,H=841.89;
  page.drawRectangle({x:0,y:H-84,width:W,height:84,color:NAVY});
  try{const b=fs.readFileSync(path.join(process.cwd(),'public','skycars-logo-official.png')); const li=await doc.embedPng(b); const s=54/li.height; page.drawImage(li,{x:42,y:H-70,width:li.width*s,height:54});}catch{}
  page.drawText('SKY CARS & MOTORCYCLES',{x:118,y:H-38,size:15,font:bold,color:WHITE});
  page.drawText('Vehicle export from China to Africa & worldwide',{x:118,y:H-53,size:8,font,color:rgb(.86,.89,.92)});
  page.drawText('QUOTATION',{x:W-145,y:H-39,size:14,font:bold,color:rgb(1,.75,.31)});
  page.drawText(input.quoteRef,{x:W-145,y:H-54,size:8,font,color:rgb(.86,.89,.92)});
  let y=H-110;
  page.drawText(input.vehicle.category==='motorcycle'?'MOTORCYCLE EXPORT QUOTATION':'VEHICLE EXPORT QUOTATION',{x:42,y,size:22,font:bold,color:NAVY}); y-=16;
  page.drawText('Prepared to help you confirm the unit, delivery route and next step.',{x:42,y,size:9,font,color:MUTED}); y-=21;
  page.drawRectangle({x:42,y:y-45,width:W-84,height:48,color:LIGHT});
  labelValue(page,'QUOTE REFERENCE',input.quoteRef,56,y-14,font,bold); labelValue(page,'ISSUED',input.issued,182,y-14,font,bold); labelValue(page,'VALID UNTIL',input.validUntil,307,y-14,font,bold); labelValue(page,'PREPARED FOR',input.customerName,432,y-14,font,bold); y-=66;
  y=heading('YOUR VEHICLE',page,y-4,bold)-3;
  const v=input.vehicle; const title=[v.model_year,v.brand,v.model].filter(Boolean).join(' ');
  let pp:any=null;
  if(input.photoUrl){try{const r=await fetch(input.photoUrl,{signal:AbortSignal.timeout(6000)}); if(r.ok){const b=Buffer.from(await r.arrayBuffer()); try{pp=await doc.embedJpg(b);}catch{try{pp=await doc.embedPng(b);}catch{}}}}catch{}}
  if(pp){const w=230;const h=Math.min(250,w*pp.height/pp.width);page.drawImage(pp,{x:W-274,y:y-h,width:w,height:h});}
  let ly=y-3;
  for(const [k,val] of [['Stock number',v.stock_no||('-')],['Vehicle',title||'-'],['Category',v.category||'-'],['Engine',v.engine||'-'],['Colour',v.color||'-'],['Location','China'],['Availability','Available - subject to team confirmation']] as any){page.drawText(A(k),{x:48,y:ly,size:8,font,color:MUTED});page.drawText(A(val),{x:127,y:ly,size:9,font:bold,color:NAVY});ly-=16;}
  if(v.url) {page.drawText('View listing: '+v.url,{x:48,y:ly-1,size:8,font:bold,color:ORANGE});}
  y=Math.min(ly-20, y-255);
  page.drawRectangle({x:42,y:y-1,width:W-84,height:2,color:ORANGE}); y-=25;
  y=heading('QUOTATION SUMMARY',page,y,bold)-3;
  const c1=48,c2=165,c3=450,c4=W-48;
  page.drawRectangle({x:42,y:y-19,width:W-84,height:22,color:NAVY});
  page.drawText('ITEM',{x:c1,y:y-13,size:7.5,font:bold,color:WHITE});page.drawText('DESCRIPTION',{x:c2,y:y-13,size:7.5,font:bold,color:WHITE});page.drawText('QTY',{x:c3-25,y:y-13,size:7.5,font:bold,color:WHITE});page.drawText('AMOUNT (USD)',{x:c4-82,y:y-13,size:7.5,font:bold,color:WHITE}); y-=31;
  page.drawText('01',{x:c1,y,size:8.5,font,color:MUTED}); page.drawText(A((v.model_year? v.model_year+' ':'')+(v.brand||'')+' '+(v.model||'')+' - Stock '+(v.stock_no||'-')),{x:c2,y,size:8.5,font,color:NAVY}); page.drawText('1',{x:c3-20,y,size:8.5,font,color:NAVY}); page.drawText(usd(input.price),{x:c4-82,y,size:8.5,font:bold,color:NAVY}); y-=17;
  page.drawText('02',{x:c1,y,size:8.5,font,color:MUTED}); page.drawText(A('Estimated '+(v.category==='motorcycle'?'motorcycle':'vehicle')+' sea shipping - indicative*'),{x:c2,y,size:8.5,font,color:NAVY}); page.drawText('1',{x:c3-20,y,size:8.5,font,color:NAVY}); page.drawText(usd(input.shippingMin)+'-'+usd(input.shippingMax),{x:c4-82,y,size:8.5,font,color:NAVY}); y-=14;
  page.drawRectangle({x:42,y:y-15,width:W-84,height:25,color:PALE});
  page.drawText('ESTIMATED TOTAL - VEHICLE + SHIPPING*',{x:c2,y:y-7,size:8.5,font:bold,color:GOLD});
  page.drawText(usd(input.price+input.shippingMin)+'-'+usd(input.price+input.shippingMax),{x:c4-82,y:y-7,size:8.5,font:bold,color:GOLD}); y-=26;
  y=drawWrapped(page,'*Indicative shipping range only. Final cost is confirmed by the team after checking the destination city/port and route. Duties, import taxes and local clearing/registration charges are excluded.',48,y,7.5,font,MUTED,W-96,10);
  y=heading('DELIVERY DESTINATION',page,y-9,bold)-2; y=drawWrapped(page,input.destination||'Not provided',48,y,9,bold,NAVY,W-96);
  y=heading('PAYMENT POLICY',page,y-7,bold)-1; y=drawWrapped(page,input.payment,48,y,8.5,font,NAVY,W-96,11);
  page.drawText('Thank you for choosing Sky Cars.',{x:42,y:42,size:8,font:bold,color:GOLD});
  page.drawText('SKY CARS & MOTORCYCLES  |  '+input.quoteRef+'  |  Issued '+input.issued+'  |  skyshcars.com  |  WhatsApp +86 157 7802 5441',{x:42,y:27,size:6.8,font,color:MUTED});

  const p2=doc.addPage([595.28,841.89]); let q=H-50;
  p2.drawText('TERMS, SHIPPING & COMPANY INFORMATION',{x:42,y:q,size:15,font:bold,color:NAVY}); q-=16; p2.drawRectangle({x:42,y:q,width:W-84,height:2,color:NAVY}); q-=24;
  q=heading('QUOTATION TERMS',p2,q,bold)-2;
  for(const t of ['Prices are in USD. Vehicle availability and specifications remain subject to the team confirmation.','Quotation validity: 7 days from the issued date. Final shipping cost and payment procedure must be confirmed in writing by the team.','Shipping estimates are guidance, not guaranteed rates. They vary by destination, route, sailing and applicable charges. East Africa is generally toward the lower end; West Africa and harder destinations toward the higher end.','Import duties, taxes and local clearing or registration charges are excluded from the vehicle price.','Exact-unit photographs are labelled as such. Representative model photos, where shown on the website, are clearly labelled and are not presented as the exact stock unit.']) q=drawWrapped(p2,'- '+t,48,q,8.3,font,NAVY,W-96,10);
  q=heading('HOW THE PROCESS WORKS',p2,q-4,bold)-1;
  for(const st of ['Confirm the exact unit and current availability with the team.','Agree the destination, port and shipping method.','Receive a confirmed quotation before payment.','Arrange payment through an independent third party agreed by both sides.']) q=drawWrapped(p2,'- '+st,48,q,8.3,font,NAVY,W-96,10);
  q=heading('SHIPPING GUIDANCE & PARTNERS',p2,q-4,bold)-1;
  q=drawWrapped(p2,'Company shipping guide: motorcycles USD 300-500; cars USD 1,200-2,000 (indicative ranges, depending on country and port). Shipping can include container and Ro-Ro options with documentation support. We work with shipping partners and intend to cover Africa; a partner is only named after their coverage for that country is verified.',48,q,8.3,font,NAVY,W-96,10);
  q=drawWrapped(p2,'Team-confirmed costs and route take precedence over these indicative ranges. Ask the team about your city/port and whether you already have a trusted shipping company or want help arranging it.',48,q-2,8.3,font,NAVY,W-96,10);
  q=heading('ABOUT SKY CARS & MOTORCYCLES',p2,q-5,bold)-1;
  q=drawWrapped(p2,'Sky Cars & Motorcycles helps international customers source cars and motorcycles in China and coordinate the shipping steps that follow. The website is the public inventory and enquiry layer; the team confirms the exact unit, route and charges before any payment.',48,q,8.3,font,NAVY,W-96,10);
  q=drawWrapped(p2,'We publish current vehicle listings with the specifications available in the inventory record, help customers request exact photos, confirm availability and request a shipping quote for a destination. Our team can also source a vehicle that is not currently listed. Our company is in Guangzhou, China, and our office and warehouse are in Foshan City. Customers are welcome to visit our office or warehouse anytime.',48,q-2,8.3,font,NAVY,W-96,10);
  q=drawWrapped(p2,'We do not offer credit or financing. Acceptance of a quotation records interest only - it does not reserve the vehicle or create a payment.',48,q-2,8.3,font,NAVY,W-96,10);
  q=heading('CONTACT & LOCATION',p2,q-7,bold)-1;
  q=drawWrapped(p2,'Website: skyshcars.com  |  WhatsApp: +86 157 7802 5441\nCompany location: Guangzhou, China  |  Office & warehouse: Foshan City, China',48,q,8.5,bold,NAVY,W-96,11);
  if(v.url) q=drawWrapped(p2,'Vehicle listing: '+v.url,48,q-1,8,font,ORANGE,W-96,10);
  p2.drawText('SKY CARS & MOTORCYCLES  |  '+input.quoteRef+'  |  Issued '+input.issued+'  |  skyshcars.com  |  WhatsApp +86 157 7802 5441',{x:42,y:27,size:6.8,font,color:MUTED});
  return await doc.save();
}
