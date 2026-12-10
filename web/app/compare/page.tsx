import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../_components/SiteChrome';
import './compare.css';

const API = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

type Plate = {
  id: string;
  slug: string;
  number: string;
  province: string;
  vehicleType: string;
  price: string;
  sku: string;
  digitSum: number;
  digitKnots: number;
  categories: { category: { name: string } }[];
};

export const metadata: Metadata = {
  title: 'So sánh biển số | Kho Biển Số Đẹp',
  robots: { index: false, follow: false },
};

export default async function Compare({ searchParams }: { searchParams: Promise<{ slugs?: string }> }) {
  const { slugs = '' } = await searchParams;
  let plates: Plate[] = [];
  let error = '';
  try {
    const r = await fetch(`${API}/plates/compare?slugs=${encodeURIComponent(slugs)}`, { cache: 'no-store' });
    if (r.ok) plates = await r.json();
    else error = 'Chọn từ 2 đến 4 biển số đang được công khai để so sánh.';
  } catch {
    error = 'Không tải được dữ liệu so sánh.';
  }

  const fields: { label: string; format: (plate: Plate) => string | number }[] = [
    { label: 'Giá niêm yết', format: (p) => `${Number(p.price).toLocaleString('vi-VN')} ₫` },
    { label: 'Tỉnh thành', format: (p) => p.province },
    { label: 'Phương tiện', format: (p) => (p.vehicleType === 'CAR' ? 'Ô tô' : 'Xe máy') },
    { label: 'Mã sản phẩm', format: (p) => p.sku },
    { label: 'Danh mục', format: (p) => p.categories.map((c) => c.category.name).join(', ') || '—' },
    { label: 'Tổng chữ số', format: (p) => p.digitSum },
    { label: 'Số nút tham khảo', format: (p) => `${p.digitKnots} nút` },
  ];

  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="wrap comparePage">
        <Link className="backLink" href="/plates">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Trở lại kho biển số</span>
        </Link>
        <div className="eyebrow" style={{ marginTop: '16px', display: 'flex' }}>
          <span /> SO SÁNH LỰA CHỌN
        </div>
        <h1>
          Đặt cạnh nhau, <em>chọn dễ hơn.</em>
        </h1>
        {error && (
          <p className="alertError" role="alert">
            {error}
          </p>
        )}
        {plates.length > 0 && (
          <div className="compareTableWrap">
            <table className="compareTable">
              <caption className="srOnly">Bảng so sánh thông số các biển số đã chọn</caption>
              <thead>
                <tr>
                  <th scope="col">Tiêu chí</th>
                  {plates.map((p) => (
                    <th scope="col" key={p.id}>
                      {p.number}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fields.map(({ label, format }) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {plates.map((p) => (
                      <td key={p.id}>{String(format(p))}</td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <th scope="row">Chi tiết</th>
                  {plates.map((p) => (
                    <td key={p.id}>
                      <Link href={`/plates/${p.slug}`} aria-label={`Xem chi tiết biển số ${p.number}`}>
                        <span>Xem chi tiết</span>
                        <ArrowRight size={15} aria-hidden="true" />
                      </Link>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
