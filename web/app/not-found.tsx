import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SiteFooter, SiteHeader } from './_components/SiteChrome';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <section className="wrap pageSection" style={{ minHeight: '60vh', display: 'grid', alignContent: 'center', justifyItems: 'center', textAlign: 'center', gap: '14px' }}>
        <div className="eyebrow">
          <span /> KHÔNG TÌM THẤY TRANG (404)
        </div>
        <h1>Trang này không còn ở đây.</h1>
        <p className="pageLead" style={{ margin: 0 }}>
          Biển số có thể đã được giao dịch, cập nhật trạng thái hoặc đường dẫn không tồn tại.
        </p>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '8px' }}>
          <Link className="button crimson" href="/">
            <span>Về trang chủ</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <Link className="button outline" href="/plates">
            <span>Khám phá kho biển số</span>
          </Link>
        </div>
      </section>
      </main>
      <SiteFooter />
    </>
  );
}
