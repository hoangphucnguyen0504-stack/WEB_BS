import type { Metadata } from 'next';
import { AdminActionProvider } from './_components/AdminActionDialog';
export const metadata:Metadata={robots:{index:false,follow:false}};
export default function AdminLayout({children}:{children:React.ReactNode}) {
  return <AdminActionProvider>{children}</AdminActionProvider>;
}
