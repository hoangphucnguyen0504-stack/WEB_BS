'use client';
import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../_components/SiteChrome';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
type Branch = {
  id: string;
  name: string;
  address: string;
  hotline: string;
  email?: string | null;
  hours?: string | null;
};

export default function AboutPage() {
  const [branches, setBranches] = useState<Branch[]>([]);

  useEffect(() => {
    fetch(`${API}/public/branches`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => setBranches(Array.isArray(rows) ? rows : []))
      .catch(() => {});
  }, []);

  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <section className="wrap pageSection">
          <h1 style={{ fontSize: 'clamp(24px, 3vw, 36px)', marginBottom: '12px' }}>Giới thiệu Kho Biển Số Đẹp</h1>
          <p><strong>Biển số xe đẹp - nâng tầm giá trị xe của bạn</strong></p>
          <p style={{ maxWidth: '75ch' }}>
            Chúng tôi cung cấp nền tảng tra cứu, tư vấn và kết nối giao dịch biển số đẹp ô tô, xe máy trên toàn quốc.
          </p>
          <ul style={{ paddingInlineStart: '20px', marginBottom: '24px' }}>
            <li><b>Xác minh hồ sơ.</b> Kiểm tra tính hợp lệ và nguồn gốc trước khi niêm yết.</li>
            <li><b>Giá niêm yết rõ ràng.</b> Giá được cập nhật bằng VNĐ, không phát sinh chi phí ẩn.</li>
            <li><b>Đồng hành thủ tục.</b> Hướng dẫn đăng ký, sang tên và định danh theo quy định.</li>
          </ul>

          <h2 style={{ fontSize: '22px', marginBottom: '12px' }}>Hệ thống chi nhánh</h2>
          {branches.length === 0 ? (
            <p>Đang cập nhật thông tin chi nhánh…</p>
          ) : (
            <div className="autoGrid">
              {branches.map((branch) => {
                const address = encodeURIComponent(branch.address);
                return (
                  <article key={branch.id} className="surfaceCard" style={{ display: 'grid', gap: '8px', alignContent: 'start' }}>
                    <h3 style={{ fontSize: '16px', margin: 0 }}>{branch.name}</h3>
                    <a
                      className="placeLocation textLink"
                      href={`https://www.google.com/maps/search/?api=1&query=${address}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MapPin size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
                      <span>{branch.address}</span>
                    </a>
                    {branch.hotline && <span>Hotline <a className="textLink" href={`tel:${branch.hotline.replace(/\s+/g, '')}`}>{branch.hotline}</a></span>}
                    {branch.email && <span>Email <a className="textLink" href={`mailto:${branch.email}`}>{branch.email}</a></span>}
                    {branch.hours && <span>Giờ làm việc {branch.hours}</span>}
                    <iframe
                      title={`Bản đồ ${branch.name}`}
                      src={`https://maps.google.com/maps?q=${address}&output=embed`}
                      loading="lazy"
                      referrerPolicy="strict-origin-when-cross-origin"
                      style={{ display: 'block', width: '100%', height: '180px', border: 0, borderRadius: '8px' }}
                    />
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
