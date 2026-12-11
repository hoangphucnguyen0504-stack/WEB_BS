import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ShieldCheck, ArrowRight } from 'lucide-react';
import '../generated.css';
import Viewed from '../Viewed';
import { SiteFooter, SiteHeader } from '../../_components/SiteChrome';
import { PlateActionBar, PlateDescription, PlateFengShuiCard, PlateImageViewer } from './PlateDetailClient';

const API = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

type RelatedPlate = {
  id: string;
  slug: string;
  number: string;
  province: string;
  price: string;
};

type Plate = {
  number: string;
  province: string;
  vehicleType: string;
  status: string;
  series?: string | null;
  digitKnots: number;
  price: string;
  originalPrice?: string | null;
  description?: string | null;
  descriptionHtml?: string | null;
  originInfo?: string | null;
  sku: string;
  views: number;
  updatedAt: string;
  categories: { category: { name: string } }[];
  similar?: RelatedPlate[];
  sameBudget?: RelatedPlate[];
};

async function getPlate(slug: string): Promise<Plate | null> {
  try {
    const res = await fetch(`${API}/plates/${encodeURIComponent(slug)}`, { cache: 'no-store' });
    return res.ok ? res.json() : null;
  } catch {
    return null;
  }
}

async function getHotline(): Promise<string> {
  try {
    const response = await fetch(`${API}/public/settings`, { cache: 'no-store' });
    if (!response.ok) return '';
    const settings = await response.json();
    return typeof settings.hotline === 'string' ? settings.hotline.trim() : '';
  } catch {
    return '';
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const plate = await getPlate(slug);
  return {
    title: plate ? `${plate.number} – Biển số đang tuyển chọn | Kho Biển Số Đẹp` : 'Không tìm thấy biển số | Kho Biển Số Đẹp',
    description: plate ? `Thông tin biển số ${plate.number} tại ${plate.province}. Liên hệ để được tư vấn.` : 'Biển số không tồn tại hoặc hiện không còn được công khai.',
    alternates: { canonical: `/plates/${slug}` },
    openGraph: plate
      ? {
        title: `${plate.number} | Kho Biển Số Đẹp`,
        description: `Biển số tại ${plate.province}`,
        images: [`${API}/plates/${encodeURIComponent(slug)}/image.svg`],
      }
      : undefined,
    robots: plate ? undefined : { index: false, follow: false },
  };
}

export default async function PlateDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [plate, hotline] = await Promise.all([getPlate(slug), getHotline()]);
  if (!plate) notFound();
  const description = plate.description?.trim();

  const discount =
    plate.originalPrice && Number(plate.originalPrice) > Number(plate.price)
      ? Math.round((1 - Number(plate.price) / Number(plate.originalPrice)) * 100)
      : 0;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: `Biển số ${plate.number}`,
    sku: plate.sku,
    description: plate.description || `Biển số ${plate.number} khu vực ${plate.province}`,
    offers: {
      '@type': 'Offer',
      priceCurrency: 'VND',
      price: Number(plate.price),
      availability: plate.status === 'AVAILABLE' ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <Viewed slug={slug} />
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="detailPage">

        <div className="wrap detailContent">
          <nav aria-label="Breadcrumb">
            <Link className="backLink" href="/plates">
              ← Trở lại kho biển số
            </Link>
          </nav>

          <div className="detailGrid">
            <div className="detailMedia">
              <PlateImageViewer slug={slug} number={plate.number} />
              {plate.descriptionHtml ? (
                <section className="plateDescription" aria-labelledby="plate-description-heading">
                  <h2 id="plate-description-heading">Thông tin chi tiết</h2>
                  <div className="newsRichBody" dangerouslySetInnerHTML={{ __html: plate.descriptionHtml }} />
                </section>
              ) : description && <PlateDescription description={description} />}
            </div>

            <section className="detailInfo">
              <div className="eyebrow">
                <span /> {plate.status === 'SOLD' ? 'BIỂN SỐ ĐÃ GIAO DỊCH' : 'BIỂN SỐ TUYỂN CHỌN'}
              </div>
              <h1>{plate.number}</h1>
              {plate.status === 'SOLD' ? (
                <p className="alertWarn">Biển số này đã hoàn tất giao dịch và không còn mở nhận tư vấn mới.</p>
              ) : (
                <>
                  {plate.status !== 'AVAILABLE' && (
                    <p className="alertWarn">
                      Biển số hiện đang ở trạng thái tạm giữ chỗ / xử lý giao dịch ({plate.status}), tạm ngừng nhận thêm giao dịch mới.
                    </p>
                  )}
                  <p className="detailPrice">
                    {Number(plate.price).toLocaleString('vi-VN')} ₫
                    {discount > 0 && <span className="discountBadge">-{discount}%</span>}
                  </p>
                  {discount > 0 && plate.originalPrice && (
                    <p className="oldPrice">Giá gốc: {Number(plate.originalPrice).toLocaleString('vi-VN')} ₫</p>
                  )}
                </>
              )}

              <div className="detailFacts">
                <div>
                  <small>Khu vực</small>
                  <b>{plate.province}</b>
                </div>
                <div>
                  <small>Phương tiện</small>
                  <b>{plate.vehicleType === 'CAR' ? 'Ô tô' : 'Xe máy'}</b>
                </div>
                <div>
                  <small>Mã sản phẩm (SKU)</small>
                  <b>{plate.sku}</b>
                </div>
                <div>
                  <small>Nhóm biển số</small>
                  <b>{plate.categories?.map((x) => x.category.name).join(', ') || 'Tuyển chọn'}</b>
                </div>
                <div>
                  <small>Số nút / Seri</small>
                  <b>{plate.digitKnots} nút {plate.series ? `· Seri ${plate.series}` : ''}</b>
                </div>
                <div>
                  <small>Lượt xem / Cập nhật</small>
                  <b>{plate.views} lượt · {new Date(plate.updatedAt).toLocaleDateString('vi-VN')}</b>
                </div>
              </div>

              <p className="detailDescription">
                Liên hệ để được tư vấn chi tiết về thông tin, hồ sơ nguồn gốc và điều kiện giao dịch theo quy định hiện hành.
              </p>

              {plate.status !== 'SOLD' && (
                <PlateActionBar slug={slug} number={plate.number} price={plate.price} status={plate.status} hotline={hotline} />
              )}
              <PlateFengShuiCard number={plate.number} />

              <div className="legalNote">
                <ShieldCheck size={18} aria-hidden="true" />
                <span>
                  Hình ảnh chỉ mang tính minh họa. Thông tin, giá và điều kiện pháp lý được xác minh trước khi giao dịch theo quy định hiện hành.
                </span>
              </div>
            </section>
          </div>

          {plate.similar && plate.similar.length > 0 && (
            <section className="relatedSection">
              <h2>Biển số tương tự</h2>
              <div className="autoGrid" style={{ marginTop: '16px' }}>
                {plate.similar.map((item) => (
                  <Link key={item.id} href={`/plates/${item.slug}`} className="surfaceCard">
                    <b className="cardNumber">{item.number}</b>
                    <p className="place">{item.province}</p>
                    <b className="statNum">{Number(item.price).toLocaleString('vi-VN')} ₫</b>
                    <span className="textLink">
                      <span>Xem chi tiết</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {plate.sameBudget && plate.sameBudget.length > 0 && (
            <section className="relatedSection">
              <h2>Cùng khoảng giá tham khảo</h2>
              <div className="autoGrid" style={{ marginTop: '16px' }}>
                {plate.sameBudget.map((item) => (
                  <Link key={item.id} href={`/plates/${item.slug}`} className="surfaceCard">
                    <b className="cardNumber">{item.number}</b>
                    <p className="place">{item.province}</p>
                    <b className="statNum">{Number(item.price).toLocaleString('vi-VN')} ₫</b>
                    <span className="textLink">
                      <span>Xem chi tiết</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
