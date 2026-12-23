import {getVehicles,getVehicleFilterOptions} from '../../lib/vehicles';import CatalogPage from '../../components/CatalogPage';
export const dynamic='force-dynamic';
type SP={q?:string;brand?:string;steering?:string;fuel?:string;body?:string;category?:string;transmission?:string;engine?:string;minPrice?:string;maxPrice?:string;minYear?:string;maxYear?:string;minMileage?:string;maxMileage?:string;stock?:string;sort?:string;page?:string};
const CATS=['car','motorcycle','truck','van','bus','machinery','other'];
export default async function Vehicles({searchParams}:{searchParams:Promise<SP>}){
  const sp=await searchParams;
  const electric=String(sp.fuel||'').toLowerCase()==='electric';
  const raw=String(sp.category||'').toLowerCase();
  const category=CATS.includes(raw)?raw:'all';
  const categoryFilter=category==='all'?undefined:category;
  const q={category:categoryFilter,search:sp.q||'',brand:sp.brand||'',steering:sp.steering||'',fuel:sp.fuel||'',bodyType:sp.body||'',transmission:sp.transmission||'',engine:sp.engine||'',minPrice:sp.minPrice?Number(sp.minPrice):undefined,maxPrice:sp.maxPrice?Number(sp.maxPrice):undefined,minYear:sp.minYear?Number(sp.minYear):undefined,maxYear:sp.maxYear?Number(sp.maxYear):undefined,minMileage:sp.minMileage?Number(sp.minMileage):undefined,maxMileage:sp.maxMileage?Number(sp.maxMileage):undefined,stock:sp.stock||'',stockStatus:((sp.stock==='sold'?'sold':sp.stock==='all'?'all':'available') as 'available'|'sold'|'all'),sort:sp.sort||'newest'};
  const [list,options]=await Promise.all([getVehicles(q),getVehicleFilterOptions(categoryFilter)]);
  const title=electric?'Electric & Hybrid':category==='all'?'All Vehicles':category==='van'?'Vans & Buses':category==='truck'?'Commercial Vehicles':category==='motorcycle'?'Motorcycles':category==='machinery'?'Heavy Machinery':'Vehicles';
  const action=category==='all'||category==='car'?'/vehicles':`/vehicles?category=${category}`;
  return <CatalogPage title={title} action={action} list={list} options={options} sp={sp} theme={electric?'electric':'vehicles'}/>;
}
