'use client';
import {usePathname} from 'next/navigation';
export default function SiteChrome({before,after,banner,chat,children}:{before:React.ReactNode;after:React.ReactNode;banner?:React.ReactNode;chat?:React.ReactNode;children:React.ReactNode}){
  const pathname=usePathname()||'/';
  const privateShell=pathname.startsWith('/admin')||pathname.startsWith('/lab');
  const homepage=pathname==='/';
  return <>{!privateShell&&!homepage&&before}{!privateShell&&!homepage&&banner}{children}{!privateShell&&<div className="skyProfileWatermark" aria-hidden="true"><img src="/skycars-profile-web.png" alt=""/></div>}{!privateShell&&chat}{!privateShell&&!homepage&&after}</>;
}
