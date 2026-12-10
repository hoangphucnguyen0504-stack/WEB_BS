import { SiteFooter, SiteHeader } from '../_components/SiteChrome';
import { PublicBanner } from '../_components/BannerSlider';
import { parseSliderConfig } from '../_lib/bannerConfig';
import { NewsBrowser, PublicPostCategory, PublicPostItem } from './NewsBrowser';

const API = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Tin tức và kiến thức | Kho Biển Số Đẹp',
  description: 'Chuyên trang tin tức đấu giá, thủ tục đăng ký định danh và kiến thức tham khảo về biển số đẹp.',
};

export default async function News() {
  let items: PublicPostItem[] = [];
  let mostRead: PublicPostItem[] = [];
  let total = 0;
  let pages = 1;
  let categories: PublicPostCategory[] = [];
  let popularTags: { name: string; count: number }[] = [];
  let promoBanners: PublicBanner[] = [];
  let sliderConfig = parseSliderConfig();

  try {
    const [postsRes, viewsRes, bannersRes, settingsRes] = await Promise.all([
      fetch(`${API}/posts?limit=10`, { cache: 'no-store' }),
      fetch(`${API}/posts?limit=5&sort=views`, { cache: 'no-store' }),
      fetch(`${API}/banners?position=SIDEBAR_PROMO`, { cache: 'no-store' }),
      fetch(`${API}/public/settings`, { cache: 'no-store' }),
    ]);

    if (postsRes.ok) {
      const payload = await postsRes.json();
      if (Array.isArray(payload)) {
        items = payload;
        total = payload.length;
      } else if (payload && typeof payload === 'object') {
        items = Array.isArray(payload.items) ? payload.items : [];
        total = Number(payload.total ?? items.length);
        pages = Number(payload.pages ?? 1);
        categories = Array.isArray(payload.categories) ? payload.categories : [];
        popularTags = Array.isArray(payload.popularTags) ? payload.popularTags : [];
      }
    }
    if (viewsRes.ok) {
      const vp = await viewsRes.json();
      if (Array.isArray(vp?.items)) mostRead = vp.items;
    }
    if (bannersRes.ok) {
      const b = await bannersRes.json();
      if (Array.isArray(b)) promoBanners = b;
    }
    if (settingsRes.ok) {
      sliderConfig = parseSliderConfig(await settingsRes.json());
    }
  } catch {
    // ignore fetch error
  }

  return (
    <>
      <SiteHeader activeHref="/news" />
      <main id="main-content" tabIndex={-1}>
        <section className="wrap pageSection newsIndex" style={{ minHeight: '65vh' }}>
          <div className="newsMasthead">
            <div>
              <div className="eyebrow">
                <span /> CHUYÊN TRANG TIN TỨC &amp; KIẾN THỨC
              </div>
              <h1>
                Tạp chí <em>Biển Số Đẹp &amp; Thủ Tục</em>
              </h1>
              <p className="pageLead">
                Cập nhật tin tức đấu giá, hướng dẫn thủ tục sang tên định danh và kiến thức tham khảo về những con số.
              </p>
            </div>
          </div>

          <NewsBrowser
            initialItems={items}
            initialTotal={total}
            initialPages={pages}
            initialCategories={categories}
            initialTags={popularTags}
            mostRead={mostRead}
            promoBanners={promoBanners}
            sliderConfig={sliderConfig}
          />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
