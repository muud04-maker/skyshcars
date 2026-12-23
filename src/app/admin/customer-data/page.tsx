import { redirect } from 'next/navigation';
import AdminShell from '../_components/AdminShell';
import { isAdmin } from '../../../lib/admin';
import { rows } from '../../../lib/db';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Customer Data & Reports', robots: { index: false, follow: false, noarchive: true } };
const num = (v: any) => Number(v || 0).toLocaleString('en-US');
export default async function Page({ searchParams }: { searchParams: Promise<{ sort?: string }> }) {
  if (!(await isAdmin())) redirect('/admin/login');
  const sp = await searchParams;
  const sort = sp.sort === 'newest' ? 'newest' : sp.sort === 'wanted' ? 'wanted' : 'importance';
  const orderBy = sort === 'newest' ? 'q.last_contact_at DESC, q.score DESC' : sort === 'wanted' ? 'q.wants_to_buy DESC, q.score DESC, q.last_contact_at DESC' : 'q.score DESC, q.wants_to_buy DESC, q.last_contact_at DESC';
  const [buyerStats, buyers, mediaStats, media, mediaTypes] = await Promise.all([
    rows<any>(`SELECT COUNT(*) total, SUM(score>=50) score50, SUM(score>=70) score70,
      SUM(wants_to_buy=1) wants, SUM(last_contact_at>=NOW()-INTERVAL 7 DAY) lastweek,
      SUM(last_contact_at>=NOW()-INTERVAL 90 DAY) last90
      FROM customer_qualifications`).then(x=>x[0]||{}),
    rows<any>(`SELECT q.customer_id,cu.full_name,cu.phone,cu.country,q.score,q.label,q.wants_to_buy,
      DATE_FORMAT(q.last_contact_at,'%Y-%m-%d %H:%i') last_contact,q.next_action
      FROM customer_qualifications q LEFT JOIN customers cu ON cu.id=q.customer_id
      WHERE COALESCE(q.do_not_contact,0)=0 ORDER BY ${orderBy} LIMIT 1000`).catch(()=>[]),
    rows<any>(`SELECT COUNT(DISTINCT c.customer_id) total,
      COUNT(DISTINCT CASE WHEN m.created_at>=NOW()-INTERVAL 7 DAY THEN c.customer_id END) last7d,
      COUNT(DISTINCT CASE WHEN m.created_at>=NOW()-INTERVAL 24 HOUR THEN c.customer_id END) last24h
      FROM messages m JOIN conversations c ON c.id=m.conversation_id
      WHERE c.channel='whatsapp' AND m.sender='customer' AND m.direction='inbound' AND m.message_type='image'`).then(x=>x[0]||{}).catch(()=>({})),
    rows<any>(`SELECT c.customer_id,cu.full_name,cu.phone,cu.country,COUNT(*) media_count,
      DATE_FORMAT(MAX(m.created_at),'%Y-%m-%d %H:%i') last_media,
      SUBSTRING_INDEX(MAX(CASE WHEN m.body LIKE 'PHOTO%' THEN m.body ELSE '' END),'\n',1) sample
      FROM messages m JOIN conversations c ON c.id=m.conversation_id JOIN customers cu ON cu.id=c.customer_id
      WHERE c.channel='whatsapp' AND m.sender='customer' AND m.direction='inbound' AND m.message_type='image'
      GROUP BY c.customer_id,cu.full_name,cu.phone,cu.country ORDER BY MAX(m.created_at) DESC LIMIT 500`).catch(()=>[]),
    rows<any>(`SELECT m.message_type,COUNT(*) n FROM messages m JOIN conversations c ON c.id=m.conversation_id
      WHERE c.channel='whatsapp' AND m.sender='customer' AND m.direction='inbound' AND m.message_type IN ('image','video','audio','document') GROUP BY m.message_type ORDER BY n DESC`).catch(()=>[])
  ]);
  return <AdminShell><main className="adminPage">
    <h1>Customer Data & Buyer Reports</h1>
    <p className="muted">One place for every qualified buyer, buyer reports, and customers who sent us media — especially vehicle pictures. Live MySQL data; refreshed on every open.</p>
<div style={{display:'flex',gap:8,alignItems:'center',margin:'10px 0 14px',flexWrap:'wrap'}}><b>Buyer sort:</b>
      <a href="/admin/customer-data?sort=importance" style={{fontWeight:sort==='importance'?700:400}}>Importance — buyer score</a> |
      <a href="/admin/customer-data?sort=newest" style={{fontWeight:sort==='newest'?700:400}}>Newest first — by time</a> |
      <a href="/admin/customer-data?sort=wanted" style={{fontWeight:sort==='wanted'?700:400}}>Wants to buy first</a>
      <span className="muted">(Active: {sort === 'newest' ? 'newest customer contact first' : sort === 'wanted' ? 'wants-to-buy first, then score' : 'buyer score/importance first'})</span></div>
        <div style={{display:'flex',gap:12,flexWrap:'wrap',margin:'14px 0'}}>
      <div style={{border:'1px solid #ddd',padding:'10px 16px',borderRadius:8}}><b>{num(buyerStats.total)}</b><br/>qualified buyer records</div>
      <div style={{border:'1px solid #ddd',padding:'10px 16px',borderRadius:8}}><b>{num(buyerStats.score70)}</b><br/>High purchase · score 70+</div>
      <div style={{border:'1px solid #ddd',padding:'10px 16px',borderRadius:8}}><b>{num(buyerStats.score50)}</b><br/>score 50+</div>
      <div style={{border:'1px solid #ddd',padding:'10px 16px',borderRadius:8}}><b>{num(buyerStats.lastweek)}</b><br/>last 7 days</div>
      <div style={{border:'1px solid #ddd',padding:'10px 16px',borderRadius:8}}><b>{num(mediaStats.total)}</b><br/>customers who sent pictures</div>
    </div>
    <h2>Media senders — pictures (latest 500)</h2>
    <p className="muted">Media breakdown: {mediaTypes.map((x:any)=>x.message_type+' '+num(x.n)).join(' · ') || '—'} · {num(mediaStats.last7d)} media senders in the last 7 days · {num(mediaStats.last24h)} in the last 24 hours.</p>
    <table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}><thead><tr><th>Customer</th><th>Country</th><th>Phone</th><th>Photos</th><th>Last photo</th><th>Customer ID</th></tr></thead><tbody>
      {media.map((x:any)=><tr key={x.customer_id} style={{borderBottom:'1px solid #eee'}}><td>{x.full_name||'—'}</td><td>{x.country||'—'}</td><td>{x.phone||'—'}</td><td>{x.media_count}</td><td>{x.last_media||'—'}</td><td>{x.customer_id}</td></tr>)}
    </tbody></table>
    <h2 style={{marginTop:24}}>All qualified buyers — sorted: {sort === 'newest' ? 'newest first by time' : sort === 'wanted' ? 'wants to buy first' : 'buyer score / importance'} (top 1000)</h2>
    <p className="muted">Score 50+: {num(buyerStats.score50)} · wants to buy: {num(buyerStats.wants)} · active last 90 days: {num(buyerStats.last90)}. Full customer history remains in <a href="/admin/customer-history">Customer History</a>.</p>
    <table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}><thead><tr><th>#</th><th>Buyer</th><th>Country</th><th>Phone</th><th>Score</th><th>Label</th><th>Wants</th><th>Last contact</th><th>Next action</th></tr></thead><tbody>
      {buyers.map((x:any,i:number)=><tr key={x.customer_id} style={{borderBottom:'1px solid #eee'}}><td>{i+1}</td><td>{x.full_name||'—'}</td><td>{x.country||'—'}</td><td>{x.phone||'—'}</td><td>{x.score||0}</td><td>{x.label||'—'}</td><td>{Number(x.wants_to_buy)===1?'Yes':'No'}</td><td>{x.last_contact||'—'}</td><td>{x.next_action||'—'}</td></tr>)}
    </tbody></table>
  </main></AdminShell>;
}
