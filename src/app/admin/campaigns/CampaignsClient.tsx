'use client';
import { useEffect, useMemo, useState } from 'react';

function obj(x:any){if(!x)return{};if(typeof x==='object')return x;try{return JSON.parse(x)}catch{return{}}}

export default function CampaignsClient(){
  const [items,setItems]=useState<any[]>([]);
  const [ads,setAds]=useState<any[]>([]);
  const [vehicles,setVehicles]=useState<any[]>([]);
  const [busy,setBusy]=useState(0);
  const [q,setQ]=useState('');
  const [ad,setAd]=useState<any>({vehicle_id:'',facebook_ref:'',notes:'',ai_instructions:'',priority:0,starts_at:'',ends_at:'',target_country:'',status:'active',featured:false});
  const [message,setMessage]=useState('');
  const [reportText,setReportText]=useState('');
  const [reportIds,setReportIds]=useState<string[]>([]);
  const [reportRef,setReportRef]=useState('');
  const [reportCountry,setReportCountry]=useState('');
  const [reportSearch,setReportSearch]=useState('');
  const [reportMessage,setReportMessage]=useState('');

  async function load(){
    const r=await fetch('/api/admin/campaigns',{cache:'no-store'});
    const j=await r.json().catch(()=>({}));
    setItems(j.campaigns||[]);setAds(j.adCampaigns||[]);setVehicles(j.vehicles||[]);
  }
  useEffect(()=>{void load()},[]);
  async function act(id:number,action:string){
    setBusy(id);
    if(action==='send')await fetch('/api/admin/campaigns',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,action})});
    else await fetch('/api/admin/campaigns',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,status:action})});
    setBusy(0);await load();
  }
  async function saveAd(){
    setMessage('');
    const r=await fetch('/api/admin/campaigns',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save_ad',campaign:ad})});
    const j=await r.json().catch(()=>({}));
    if(!r.ok)return setMessage(j.error||'Could not save advertisement');
    setMessage('Advertisement campaign saved.');
    setAd({vehicle_id:'',facebook_ref:'',notes:'',ai_instructions:'',priority:0,starts_at:'',ends_at:'',target_country:'',status:'active',featured:false});
    await load();
  }
  async function setAdStatus(row:any,status:string){
    setBusy(Number(row.id));
    const r=await fetch('/api/admin/campaigns',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({...row,id:row.id,ad_campaign:true,status})});
    const j=await r.json().catch(()=>({}));
    setBusy(0);setMessage(r.ok?'Advertisement status updated.':j.error||'Could not update advertisement');await load();
  }
  const choices=useMemo(()=>{
    const needle=q.trim().toLowerCase();
    return vehicles.filter(v=>!needle||[v.stock_no,v.brand,v.model,v.model_year,v.price_usd].some(x=>String(x||'').toLowerCase().includes(needle))).slice(0,80);
  },[vehicles,q]);
  const reportChoices=useMemo(()=>{
    const needle=reportSearch.trim().toLowerCase();
    return vehicles.filter(v=>!needle||[v.stock_no,v.brand,v.model,v.model_year,v.price_usd].some(x=>String(x||'').toLowerCase().includes(needle))).slice(0,40);
  },[vehicles,reportSearch]);
  function toggleReportVehicle(id:string){
    setReportIds(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id]);
  }
  async function saveReportedAd(){
    setReportMessage('');
    const r=await fetch('/api/admin/campaigns',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'report_ad',report:{ad_text:reportText,vehicle_ids:reportIds,source_ref:reportRef,target_country:reportCountry}})});
    const j=await r.json().catch(()=>({}));
    if(!r.ok)return setReportMessage(j.error||'Could not save the ad report');
    setReportMessage('Ad report saved for AI Sales — '+j.saved+' vehicle(s) linked. It is active now.');
    setReportText('');setReportIds([]);setReportRef('');setReportCountry('');setReportSearch('');
    await load();
  }
  const selected=vehicles.find(v=>String(v.id)===String(ad.vehicle_id));

  return <div style={{display:'grid',gap:18}}>
    <section className="card" style={{border:'2px solid #d4a017'}}>
      <div className="sectionHead"><div><h2>Report an ad customer saw — tell AI Sales</h2><p className="muted">For ads arranged outside this system: paste the exact ad text, message or link a customer reported. Tick every vehicle shown in that ad. AI Sales gets this immediately — no Meta reference is required.</p></div><span className="badge">AI Sales</span></div>
      <label>What did the customer see?<textarea rows={5} value={reportText} onChange={e=>setReportText(e.target.value)} placeholder="Paste the full advertisement text, caption or message here. Example: SAME PRICE. TWO VERY DIFFERENT RIDES — 2017 JMC Yusheng 350 $5,156 and 2016 Kawasaki Z1000 $5,156." /></label>
      <div className="formGrid">
        <label>Find advertised vehicles<input value={reportSearch} onChange={e=>setReportSearch(e.target.value)} placeholder="Stock, brand, model, year or price" /></label>
        <label>Meta post/ad reference — optional<input value={reportRef} onChange={e=>setReportRef(e.target.value)} placeholder="Not required for manually reported ads" /></label>
        <label>Target country — optional<input value={reportCountry} onChange={e=>setReportCountry(e.target.value)} placeholder="e.g. Nigeria, Kenya, Zimbabwe" /></label>
      </div>
      <p><b>Vehicles shown in the ad</b> <span className="muted">— tick one or more ({reportIds.length} selected)</span></p>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(260px,1fr))',gap:6,maxHeight:220,overflow:'auto',border:'1px solid #ddd',padding:10,borderRadius:8}}>
        {reportChoices.map(v=><label key={v.id} style={{display:'flex',gap:6,alignItems:'flex-start'}}><input type="checkbox" checked={reportIds.includes(String(v.id))} onChange={()=>toggleReportVehicle(String(v.id))} /><span>{v.stock_no} — {v.model_year||''} {v.brand||''} {v.model||''} — ${Number(v.price_usd||0).toLocaleString()}</span></label>)}
      </div>
      <button className="btn" disabled={!reportText.trim()||reportIds.length===0} onClick={saveReportedAd}>Save ad report for AI Sales</button>
      {reportMessage&&<p><b>{reportMessage}</b></p>}
    </section>
    <section className="card">
      <div className="sectionHead"><div><h2>Today&apos;s Advertisements</h2><p className="muted"><b>Paid advertising is manual only.</b> These records only give the AI agents context about which vehicles you are advertising. No AI agent can create, activate, pause, retarget or change the budget of any paid Meta campaign. Organic Facebook publication is a separate control on the Social Publishing page.</p><p className="muted">Link every active advertisement to its exact vehicle. Exact Meta referral data and the customer&apos;s own vehicle choice always outrank campaign context.</p></div><span className="badge">{ads.filter(a=>a.status==='active').length} active</span></div>
      <div className="formGrid">
        <label>Search inventory<input value={q} onChange={e=>setQ(e.target.value)} placeholder="Stock, make, model, year or price" /></label>
        <label>Vehicle<select value={ad.vehicle_id} onChange={e=>setAd({...ad,vehicle_id:e.target.value})}><option value="">Choose available vehicle</option>{choices.map(v=><option key={v.id} value={v.id}>{v.stock_no} - {v.model_year||''} {v.brand||''} {v.model||''} - ${Number(v.price_usd||0).toLocaleString()}</option>)}</select></label>
        <label>Meta ad/post or Click-to-WhatsApp reference<input value={ad.facebook_ref} onChange={e=>setAd({...ad,facebook_ref:e.target.value})} placeholder="Exact post ID, ad ID or ctwa ref" /></label>
        <label>Advertisement priority<input type="number" min="-100" max="100" value={ad.priority} onChange={e=>setAd({...ad,priority:Number(e.target.value)})} /><small className="muted">Higher wins when more than one active campaign could apply.</small></label>
        <label>Target country<input value={ad.target_country||''} onChange={e=>setAd({...ad,target_country:e.target.value})} placeholder="e.g. Kenya, Somalia, China" /></label>
        <label>Start date<input type="datetime-local" value={ad.starts_at} onChange={e=>setAd({...ad,starts_at:e.target.value})} /></label>
        <label>End date<input type="datetime-local" value={ad.ends_at} onChange={e=>setAd({...ad,ends_at:e.target.value})} /></label>
        <label>Status<select value={ad.status} onChange={e=>setAd({...ad,status:e.target.value})}><option value="active">Active</option><option value="paused">Paused</option><option value="ended">Ended</option></select></label>
        <label style={{display:'flex',alignItems:'center',gap:8}}><input type="checkbox" checked={!!ad.featured} onChange={e=>setAd({...ad,featured:e.target.checked})} />Featured advertisement</label>
      </div>
      <label>Campaign notes<textarea rows={3} value={ad.notes} onChange={e=>setAd({...ad,notes:e.target.value})} placeholder="Optional sales guidance. Inventory price and availability remain authoritative." /></label>
      <label>Custom AI instructions<textarea rows={3} value={ad.ai_instructions} onChange={e=>setAd({...ad,ai_instructions:e.target.value})} placeholder="Instructions for replies from this advertisement. Never overrides verified inventory facts." /></label>
      {selected&&<p className="muted"><b>AI will receive:</b> {selected.model_year||''} {selected.brand||''} {selected.model||''} ({selected.stock_no}) at the current verified inventory price. The campaign is only used when the customer or referral supports this vehicle.</p>}
      <button className="btn" disabled={!ad.vehicle_id} onClick={saveAd}>Save advertisement campaign</button>
      {message&&<p><b>{message}</b></p>}
      <div style={{display:'grid',gap:8,marginTop:14}}>{ads.length?ads.map(row=><div className="contextBlock" key={row.id}><b>{row.model_year} {row.brand} {row.model}</b> <span className="muted">| {row.stock_no} | {row.status} | ${Number(row.price_usd||0).toLocaleString()} | priority {Number(row.priority||0)}</span><p className="muted">{row.facebook_ref?`Ad reference: ${row.facebook_ref}`:'No ad reference'} {row.starts_at?`| Starts ${String(row.starts_at).slice(0,16)}`:''} {row.ends_at?`| Ends ${String(row.ends_at).slice(0,16)}`:''}{row.target_country?` | Target ${row.target_country}`:''} | {Number(row.inquiry_count||0)} inquiry(s){row.last_inquiry_at?` | last ${String(row.last_inquiry_at).slice(0,16)}`:''}</p>{row.ai_instructions&&<p><b>AI:</b> {row.ai_instructions}</p>}{row.notes&&<p>{row.notes}</p>}<button className="miniBtn" disabled={busy===Number(row.id)} onClick={()=>setAdStatus(row,row.status==='active'?'paused':'active')}>{row.status==='active'?'Pause':'Activate'}</button> <button className="miniBtn" disabled={busy===Number(row.id)} onClick={()=>setAdStatus(row,'ended')}>End</button></div>):<p className="muted">No advertised vehicles configured.</p>}</div>
    </section>

    <section><h2>Vehicle publishing campaigns</h2><div style={{display:'grid',gap:12}}>{items.length===0?<div className="card"><p>No publishing campaigns yet.</p></div>:items.map(x=>{const ch=obj(x.channels);return <div className="card" key={x.id}><div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div><h3 style={{margin:0}}>{x.title}</h3><p className="muted">{x.stock_no||''} | {x.status} | {x.reason}</p></div><div>{ch.facebook?'Facebook ':''}{ch.whatsapp?'WhatsApp':''}</div></div>{x.last_error&&<p style={{color:'#a00'}}>{x.last_error}</p>}<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{x.status==='draft'&&<button className="btn" onClick={()=>act(x.id,'approved')}>Approve</button>}{['draft','approved','failed'].includes(x.status)&&<button className="btn" disabled={busy===x.id} onClick={()=>act(x.id,'send')}>{busy===x.id?'Sending...':'Send now'}</button>}{!['sent','cancelled'].includes(x.status)&&<button className="btn" onClick={()=>act(x.id,'cancelled')}>Cancel</button>}</div></div>})}</div></section>
  </div>;
}
