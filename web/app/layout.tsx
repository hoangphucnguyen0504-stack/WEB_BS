import type { Metadata } from 'next';
import { Be_Vietnam_Pro } from 'next/font/google';
import { CartProvider } from './_components/CartProvider';
import './style.css';
import './sold-plates.css';
import './plates.css';
import './storefront.css';

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Kho Biển Số Đẹp | Chọn biển số theo phong cách của bạn',
  description: 'Tra cứu kho biển số ô tô, xe máy. Giá minh bạch, tư vấn tận tâm và hỗ trợ thủ tục theo quy định.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" className={beVietnamPro.variable}>
      <body>
        <CartProvider>{children}</CartProvider>
      </body>
    </html>
  );
}
