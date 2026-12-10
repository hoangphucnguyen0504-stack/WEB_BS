import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Giỏ hàng biển số & Đề nghị giữ chỗ | Kho Biển Số Đẹp',
  robots: { index: false, follow: false },
};

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children;
}
