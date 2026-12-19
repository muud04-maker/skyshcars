'use client';

import { useCallback,useEffect,useState } from 'react';

const EMPTY:any={name:'',company:'',partner_type:'supplier',contact_person:'',phone:'',whatsapp:'',email:'',country:'',city:'',
  service_countries:'',categories:'',brands:'',ports:'',languages:'',customer_summary:'',private_notes:'',share_contact:false,active:true};

export default function PartnersClient(){
  const [items,setItems]=useState<any[]>([]),[form,setForm]=useState<any>(EMPTY),[q,setQ]=useState(''),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
  const load=useCallback(async()=>{
    const r=await fetch('/api/admin/partners?q='+encodeURIComponent(q),{cache:'no-store'});const j=await r.json().catch(()=>({}));if(r.ok)setItems(j.partners||[]);else setMsg(j.error||'Could not load partners');
  },[q]);
  useEffect(()=>{void load()},[load]);
  const set=(key:string,value:any)=>setForm((x:any)=>({...x,[key]:value}));
  function edit(row:any){
    setForm({...EMPTY,...row,
      service_countries:(row.service_countries_list||[]).join(', '),categories:(row.categories_list||[]).join(', '),
      brands:(row.brands_list||[]).join(', '),ports:(row.ports_list||[]).join(', ')});
    window.scrollTo({top:0,behavior:'smooth'});
  }
  async function save(event:any){
    event.preventDefault();setBusy(true);setMsg('Saving…');
    const r=await fetch('/api/admin/partners',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(form)});
    const j=await r.json().catch(()=>({}));setBusy(false);setMsg(r.ok?'Partner saved and available to the sales AI when relevant.':j.error||'Could not save');
    if(r.ok){setForm(EMPTY);await load()}
  }
  async function remove(row:any){
    if(!confirm(`Deactivate ${row.name}? Their contact will no longer be used by the sales AI.`))return;
    const r=await fetch('/api/admin/partners',{method:'DELETE',headers:{'content-type':'application/json'},body:JSON.stringify({id:row.id})});
    if(r.ok){setMsg('Partner deactivated.');await load()}
  }
  return <>
    <form className="vehicleForm card" onSubmit={save}>
      <div className="sectionHead"><div><h2>{form.id?'Edit partner':'Add verified partner'}</h2><p className="muted">Enter only confirmed information. Leave unknown fields empty.</p></div></div>
      <div className="formGrid">
        <label>Partner name *<input required value={form.name} onChange={e=>set('name',e.target.value)}/></label>
        <label>Company<input value={form.company} onChange={e=>set('company',e.target.value)}/></label>
        <label>Type<select value={form.partner_type} onChange={e=>set('partner_type',e.target.value)}>{['supplier','shipping','local_agent','dealer','inspection','other'].map(x=><option key={x} value={x}>{x.replace('_',' ')}</option>)}</select></label>
        <label>Contact person<input value={form.contact_person} onChange={e=>set('contact_person',e.target.value)}/></label>
        <label>Phone<input value={form.phone} onChange={e=>set('phone',e.target.value)}/></label>
        <label>WhatsApp<input value={form.whatsapp} onChange={e=>set('whatsapp',e.target.value)}/></label>
        <label>Email<input type="email" value={form.email} onChange={e=>set('email',e.target.value)}/></label>
        <label>Base country<input value={form.country} onChange={e=>set('country',e.target.value)}/></label>
        <label>City<input value={form.city} onChange={e=>set('city',e.target.value)}/></label>
        <label className="wide">Service countries <span className="muted">(comma or new line)</span><textarea rows={2} value={form.service_countries} onChange={e=>set('service_countries',e.target.value)}/></label>
        <label>Vehicle machinery categories<input value={form.categories} onChange={e=>set('categories',e.target.value)} placeholder="car, motorcycle, machinery"/></label>
        <label>Brands<input value={form.brands} onChange={e=>set('brands',e.target.value)}/></label>
        <label>Ports<input value={form.ports} onChange={e=>set('ports',e.target.value)}/></label>
        <label>Languages<input value={form.languages} onChange={e=>set('languages',e.target.value)}/></label>
        <label className="wide">Customer-safe description<textarea rows={3} value={form.customer_summary} onChange={e=>set('customer_summary',e.target.value)} placeholder="Facts the AI may say to a customer."/></label>
        <label className="wide">Private internal notes<textarea rows={3} value={form.private_notes} onChange={e=>set('private_notes',e.target.value)} placeholder="Never shown to customers."/></label>
      </div>
      <label className="automationToggle"><input type="checkbox" checked={!!form.share_contact} onChange={e=>set('share_contact',e.target.checked)}/> Allow the sales AI to give this partner’s phone, WhatsApp or email to customers</label>
      <label className="automationToggle"><input type="checkbox" checked={form.active!==false} onChange={e=>set('active',e.target.checked)}/> Active and available to the AI</label>
      <div className="pager"><button className="btn" disabled={busy||!form.name.trim()}>{busy?'Saving…':'Save partner'}</button>{form.id?<button type="button" className="btn alt" onClick={()=>setForm(EMPTY)}>Cancel edit</button>:null}<span>{msg}</span></div>
    </form>
    <div className="chTools"><label className="wide">Search partner, country, phone, category or brand<input value={q} onChange={e=>setQ(e.target.value)} placeholder="e.g. Kenya, excavator, Mombasa, WhatsApp"/></label><button type="button" className="miniBtn" onClick={()=>void load()}>Search</button></div>
    <div className="knowledgeGrid">{items.map(row=><article className="card" key={row.id}>
      <div className="knowledgeHead"><b>{row.name}</b><span className={'badge '+(row.active?'':'pending')}>{row.active?'Active':'Paused'}</span></div>
      <p><b>{row.partner_type.replace('_',' ')}</b> · {row.country||'Country unknown'} {row.city?`· ${row.city}`:''}</p>
      <p className="muted">Countries: {row.service_countries_list.join(', ')||'not recorded'}</p>
      <p className="muted">Categories: {row.categories_list.join(', ')||'not recorded'}</p>
      <p className="muted">Brands: {row.brands_list.join(', ')||'not recorded'}</p>
      <p><b>Contact:</b> {[row.contact_person,row.phone,row.whatsapp,row.email].filter(Boolean).join(' · ')||'not recorded'}</p>
      <p><b>Customer sharing:</b> {row.share_contact?'Allowed':'Internal only'}</p>
      {row.customer_summary?<p>{row.customer_summary}</p>:null}
      <div className="mediaActions"><button type="button" className="miniBtn" onClick={()=>edit(row)}>Edit</button><button type="button" className="miniBtn danger" onClick={()=>void remove(row)}>Deactivate</button></div>
    </article>)}</div>
    {!items.length?<div className="card"><p className="muted">No partner records yet. Add only confirmed partner details; unknown values stay empty.</p></div>:null}
  </>;
}
