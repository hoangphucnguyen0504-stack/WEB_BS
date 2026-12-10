'use client';
import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Crown,
  Gem,
  MapPin,
  Search,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { SiteFooter, SiteHeader } from './_components/SiteChrome';
import { type PlateCardItem } from './_components/PlateCard';
import { BannerSlider, PublicBanner } from './_components/BannerSlider';
import { readHomeShelves } from './_lib/homeShelves';
import { HomePlateShelves } from './_components/HomePlateShelves';
import { parseSliderConfig, SliderConfig } from './_lib/bannerConfig';
import { optionalAuthFetch } from './_lib/apiFetch';
import { HomePlateStrip } from './_components/HomePlateStrip';
import './home.css';

declare global {
  interface Window {
    turnstile?: {
      render: (
        target: string,
        options: { sitekey: string; callback: (token: string) => void; 'expired-callback': () => void },
      ) => string;
    };
  }
}

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
const TURNSTILE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

export default function Home() {
  const [shelves, setShelves] = useState<ReturnType<typeof readHomeShelves>>([]);
  const [plates, setPlates] = useState<PlateCardItem[]>([]);
  const [total, setTotal] = useState(0);
  const [banners, setBanners] = useState<PublicBanner[]>([]);
  const [bannersLoaded, setBannersLoaded] = useState(false);
  const [sliderConfig, setSliderConfig] = useState<SliderConfig>({ autoPlay: true, intervalMs: 5000 });
  const [dynamicCats, setDynamicCats] = useState<{ slug: string; name: string; description?: string | null; _count: { maps: number } }[]>([]);
  const [branches, setBranches] = useState<{ id: string; name: string; address: string; hotline: string }[]>([]);
  const [hiddenSections, setHiddenSections] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [captchaToken, setCaptchaToken] = useState('');

  const showToast = (text: string) => {
    setToast(text);
    setTimeout(() => setToast(''), 3200);
  };

  const loadPlates = async (
    q = '',
    filters: { vehicleType?: string; province?: string } = {},
  ) => {
    setStatus('loading');
    try {
      const params = new URLSearchParams({ limit: '8' });
      if (filters.vehicleType) params.set('vehicleType', filters.vehicleType);
      if (filters.province) params.set('province', filters.province);
      if (q) params.set('q', q);
      const res = await fetch(`${API}/plates?${params}`, { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setPlates(data.items ?? []);
      setTotal(data.total ?? 0);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    void loadPlates();
    try {
      const localFavs = JSON.parse(localStorage.getItem('kbs_favorites') || '[]') as string[];
      if (Array.isArray(localFavs)) setFavorites(new Set(localFavs));
    } catch {
      // ignore storage errors
    }
    void optionalAuthFetch('/account/favorites')
      .then(async (r) => (r.ok ? ((await r.json()) as { plate: { slug: string } }[]) : null))
      .then((rows) => {
        if (Array.isArray(rows)) setFavorites(new Set(rows.map((r) => r.plate.slug)));
      })
      .catch(() => { });

    void Promise.allSettled([
      fetch(`${API}/banners`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : [])),
      fetch(`${API}/plates/categories`).then((r) => (r.ok ? r.json() : [])),
      fetch(`${API}/public/branches`).then((r) => (r.ok ? r.json() : [])),
      fetch(`${API}/public/homepage-sections`).then((r) => (r.ok ? r.json() : [])),
      fetch(`${API}/public/settings`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})),
    ]).then(([bRes, cRes, brRes, sRes, stRes]) => {
      if (bRes.status === 'fulfilled' && Array.isArray(bRes.value)) setBanners(bRes.value);
      setBannersLoaded(true);
      if (cRes.status === 'fulfilled' && Array.isArray(cRes.value)) setDynamicCats(cRes.value);
      if (brRes.status === 'fulfilled' && Array.isArray(brRes.value)) setBranches(brRes.value);
      if (sRes.status === 'fulfilled' && Array.isArray(sRes.value) && sRes.value.length > 0) {
        const visibleKeys = new Set((sRes.value as { key: string }[]).map((x) => x.key));
        const allKeys = ['banner', 'search', 'categories', 'vip', 'latest', 'process', 'branches', 'consultation'];
        setHiddenSections(new Set(allKeys.filter((k) => !visibleKeys.has(k))));
      }
      if (stRes.status === 'fulfilled' && stRes.value && typeof stRes.value === 'object') {
        setShelves(readHomeShelves((stRes.value as { homePlateShelves?: unknown }).homePlateShelves));
        setSliderConfig(parseSliderConfig(stRes.value as Record<string, string>));
      } else {
        setShelves(readHomeShelves(undefined));
      }
    });

    const syncDynamicLayout = () => {
      if (document.visibilityState !== 'visible') return;
      void Promise.allSettled([
        fetch(`${API}/banners`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
        fetch(`${API}/public/homepage-sections`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
        fetch(`${API}/public/settings`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      ]).then(([bRes, sRes, stRes]) => {
        if (bRes.status === 'fulfilled' && Array.isArray(bRes.value)) setBanners(bRes.value);
        if (sRes.status === 'fulfilled' && Array.isArray(sRes.value) && sRes.value.length > 0) {
          const visibleKeys = new Set((sRes.value as { key: string }[]).map((x) => x.key));
          const allKeys = ['banner', 'search', 'categories', 'vip', 'latest', 'process', 'branches', 'consultation'];
          setHiddenSections(new Set(allKeys.filter((k) => !visibleKeys.has(k))));
        }
        if (stRes.status === 'fulfilled' && stRes.value && typeof stRes.value === 'object') {
          const st = stRes.value as Record<string, unknown>;
          setShelves(readHomeShelves(st.homePlateShelves));
          setSliderConfig(parseSliderConfig(st as Record<string, string>));
        }
      });
    };
    document.addEventListener('visibilitychange', syncDynamicLayout);
    return () => {
      document.removeEventListener('visibilitychange', syncDynamicLayout);
    };
  }, []);

  useEffect(() => {
    if (!TURNSTILE_KEY) return;
    let widget: string | undefined;
    const render = () => {
      if (window.turnstile && !widget) {
        widget = window.turnstile.render('#turnstile-widget', {
          sitekey: TURNSTILE_KEY,
          callback: setCaptchaToken,
          'expired-callback': () => setCaptchaToken(''),
        });
      }
    };
    let script = document.querySelector<HTMLScriptElement>('#turnstile-script');
    if (!script) {
      script = document.createElement('script');
      script.id = 'turnstile-script';
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = render;
      document.head.append(script);
    } else {
      script.addEventListener('load', render);
    }
    render();
    return () => {
      script?.removeEventListener('load', render);
    };
  }, []);

  async function submitSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    await loadPlates(String(form.get('q') ?? ''), {
      vehicleType: String(form.get('vehicleType') ?? ''),
      province: String(form.get('province') ?? ''),
    });
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    document.querySelector('#kho')?.scrollIntoView({ behavior });
  }

  async function submitConsultation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!captchaToken) {
      setMessage(
        TURNSTILE_KEY
          ? 'Vui lòng hoàn thành bước xác minh CAPTCHA.'
          : 'Biểu mẫu chưa được cấu hình CAPTCHA. Vui lòng liên hệ qua hotline.',
      );
      return;
    }
    setBusy(true);
    setMessage('');
    const form = new FormData(e.currentTarget);
    try {
      const res = await fetch(`${API}/consultations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.get('name'),
          phone: form.get('phone'),
          message: form.get('message'),
          captchaToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Không gửi được yêu cầu.');
      }
      setMessage('Yêu cầu đã được tiếp nhận. Chuyên viên sẽ liên hệ bạn sớm.');
      showToast('Đã gửi yêu cầu tư vấn thành công.');
      setCaptchaToken('');
      e.currentTarget.reset();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Không kết nối được máy chủ. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  const collections = [
    { slug: 'tu-quy', icon: <Crown size={20} aria-hidden="true" />, name: 'Tứ quý', desc: 'Bốn số trùng uy quyền, nổi bật' },
    { slug: 'loc-phat', icon: <Gem size={20} aria-hidden="true" />, name: 'Lộc phát', desc: 'Đuôi 68 · 86 phát tài, phát lộc' },
    { slug: 'sanh-tien', icon: <TrendingUp size={20} aria-hidden="true" />, name: 'Sảnh tiến', desc: 'Dãy số tiến bước vững vàng' },
    { slug: 'so-ganh', icon: <Sparkles size={20} aria-hidden="true" />, name: 'Số gánh', desc: 'Cấu trúc cân đối, ấn tượng' },
    { slug: '', icon: <MapPin size={20} aria-hidden="true" />, name: 'Theo tỉnh thành', desc: 'Chọn đầu số địa phương yêu thích' },
  ];

  const homeTopBanners = banners.filter((b) => b.position === 'HOME_TOP');
  const homeBackground = banners.find((b) => b.position === 'HOME_BACKGROUND');
  const homeMiddleBanners = banners.filter((b) => !b.position || b.position === 'HOME_MIDDLE');
  const homeShelfBanners = hiddenSections.has('banner') ? [] : banners.filter((b) => b.position === 'HOME_SHELF');
  const showBannerArea = (Boolean(homeBackground) || homeTopBanners.length > 0) && !hiddenSections.has('banner');
  const hasHomeBg = Boolean(homeBackground) && !hiddenSections.has('banner');

  function renderCollectionBadge(slug: string, name: string, fallbackIcon: React.ReactNode) {
    const key = `${slug} ${name}`.toLowerCase();
    if (key.includes('loc-phat') || key.includes('lộc phát')) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/figma/coin-icon.svg" alt="" width={34} height={32} className="catSvgIcon" />
      );
    }
    if (key.includes('ngu-quy') || key.includes('ngũ quý')) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/figma/diamond-icon.svg" alt="" width={32} height={32} className="catSvgIcon" />
      );
    }
    if (key.includes('nhieu-so-6') || key.includes('nhiều số 6')) {
      return <span className="catNumeral">666</span>;
    }
    if (key.includes('nhieu-so-8') || key.includes('nhiều số 8')) {
      return <span className="catNumeral">888</span>;
    }
    if (key.includes('nhieu-so-9') || key.includes('nhiều số 9')) {
      return <span className="catNumeral">999</span>;
    }
    return fallbackIcon;
  }

  return (
    <>
      <SiteHeader favCount={favorites.size} />
      <main id="main-content" tabIndex={-1} className="homePage">

        <div className={hasHomeBg ? 'homeHeroZone homeHeroZoneHasBg' : 'homeHeroZone'}>
          {hasHomeBg && homeBackground && (
            <div className="homeHeroBgLayer">
              <BannerSlider banners={[homeBackground]} position="HOME_BACKGROUND" autoPlay={false} />
            </div>
          )}
          <div className={hasHomeBg ? 'homeHeroForeground' : undefined}>
            <h1 className="srOnly">Kho Biển Số Đẹp</h1>
            {showBannerArea ? (
              <div className={hasHomeBg ? 'homeBannerStack homeBannerStackWithBackground' : 'homeBannerStack'}>
                {homeTopBanners.length > 0 && (
                  <div className="wrap homeBannerCarousel">
                    <BannerSlider
                      banners={homeTopBanners}
                      position="HOME_TOP"
                      autoPlay={sliderConfig.autoPlay}
                      intervalMs={sliderConfig.intervalMs}
                    />
                  </div>
                )}
              </div>
            ) : !bannersLoaded && !hiddenSections.has('banner') ? (
              <div className="wrap homeHeroPlaceholder" aria-hidden="true" />
            ) : null}
          </div>
        </div>

        {!hiddenSections.has('search') && (
          <section className="wrap homeSearchCard" aria-label="Tìm kiếm biển số nhanh">
              <form className="homeSearchMainRow" onSubmit={submitSearch}>
                <div className="homeSearchInputBox">
                  <Search size={18} aria-hidden="true" />
                  <label className="srOnly" htmlFor="home-search-q">Tìm biển số</label>
                  <input id="home-search-q" name="q" placeholder="Nhập biển số cần tìm (VD: 888.88, 51K...)" maxLength={32} />
                </div>
                <div className="homeSearchSelectWrap">
                  <label className="srOnly" htmlFor="home-search-province">Mã tỉnh hoặc thành phố</label>
                  <select id="home-search-province" name="province" defaultValue="">
                    <option value="">Tất cả tỉnh</option>
                    {['29', '30', '51', '60', '68', '15', '37', '99', '36', '14', '43', '47', '89', '49', '20', '19'].map(code => (
                      <option key={code} value={code}>Đầu số {code}</option>
                    ))}
                  </select>
                </div>
                <div className="homeSearchSelectWrap">
                  <label className="srOnly" htmlFor="home-search-vehicle">Loại phương tiện</label>
                  <select id="home-search-vehicle" name="vehicleType" defaultValue="">
                    <option value="">Tất cả loại xe</option>
                    <option value="CAR">Ô tô</option>
                    <option value="MOTORBIKE">Xe máy</option>
                  </select>
                </div>
                <button className="button crimson homeSearchSubmit" type="submit">
                  <span>Tìm kiếm</span>
                </button>
              </form>

              <div className="homeSearchMetaRows">
                <div className="homeSearchMetaLine">
                  <div className="homeSearchGroup">
                    <span className="homeSearchGroupLabel">Phân loại:</span>
                    <div className="homeQuickPillRow">
                      <Link className="homeQuickPill" href="/plates?category=ngu-quy">Ngũ quý</Link>
                      <Link className="homeQuickPill" href="/plates?category=tu-quy">Tứ quý</Link>
                      <Link className="homeQuickPill" href="/plates?category=loc-phat">Lộc phát</Link>
                      <Link className="homeQuickPill" href="/plates?category=sanh-tien">Sảnh tiến</Link>
                      <Link className="homeQuickPill" href="/plates?category=than-tai">Thần tài</Link>
                    </div>
                  </div>
                  <nav className="homeSearchGroup" aria-label="Lọc nhanh theo ngũ hành">
                    <span className="homeSearchGroupLabel">Ngũ hành:</span>
                    <div className="homeQuickPillRow">
                      {([['KIM', 'Kim'], ['MOC', 'Mộc'], ['THUY', 'Thủy'], ['HOA', 'Hỏa'], ['THO', 'Thổ']] as const).map(([code, name]) => (
                        <Link key={code} className="homeQuickPill" href={`/plates?element=${code}`}>{name}</Link>
                      ))}
                      <Link className="homeQuickPill homeQuickPillGold" href="/phong-thuy">Tra phong thủy</Link>
                    </div>
                  </nav>
                </div>

                <div className="homeSearchMetaLine">
                  <div className="homeProvinceStrip">
                    <span className="homeSearchGroupLabel">Đầu số:</span>
                    <nav className="homeProvinceScroll" aria-label="Lọc nhanh theo mã tỉnh">
                      {['29', '30', '51', '60', '68', '15', '37', '99', '36', '14', '43', '47', '89', '49', '20', '19'].map(code => (
                        <Link key={code} className="homeProvincePill" href={`/plates?province=${code}`}>{code}</Link>
                      ))}
                    </nav>
                  </div>
                  <Link className="textLink" href="/plates">
                    <span>Tìm kiếm nâng cao</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </div>
          </section>
        )}

      {!hiddenSections.has('categories') && (
        <section className="wrap categories" id="danh-muc">
          <div className="sectionHead">
            <div>
              <h2>
                Chọn theo <em>gu của bạn</em>
              </h2>
            </div>
            <Link className="textLink" href="/plates">
              <span>Xem tất cả danh mục</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <div className="categoryRow">
            {(dynamicCats.length >= 4
              ? dynamicCats.slice(0, 5).map((dc, idx) => ({
                slug: dc.slug,
                icon: renderCollectionBadge(dc.slug, dc.name, collections[idx % collections.length].icon),
                name: dc.name,
                desc: dc.description || `${dc._count.maps} biển đang mở`,
              }))
              : collections.map((c) => ({
                ...c,
                icon: renderCollectionBadge(c.slug, c.name, c.icon),
              }))
            ).map((c) => (
              <Link
                className="category"
                href={c.slug ? `/plates?category=${c.slug}` : '/plates'}
                key={c.name}
              >
                <span className="catIcon">{c.icon}</span>
                <div className="categoryText">
                  <b>{c.name}</b>
                  <small>{c.desc}</small>
                </div>
                <span className="catArrow">
                  <ArrowUpRight size={17} aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <HomePlateShelves
        shelves={hiddenSections.has('vip') ? shelves.filter((s) => s.filter !== 'vip') : shelves}
        banners={homeShelfBanners}
        sliderConfig={sliderConfig}
      />

      {!hiddenSections.has('latest') && (
      <section className="inventory" id="kho">
        <div className="wrap">
          <div className="sectionHead">
            <div>
              <div className="eyebrow">
                <span /> CẬP NHẬT HẰNG NGÀY
              </div>
              <h2>
                Những lựa chọn <em>đáng chú ý</em>
              </h2>
            </div>
            <Link className="textLink" href="/plates">
              <span>Xem toàn bộ kho số</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>

          {status === 'loading' && (
            <div className="homePlateStripGrid homePlateStripLoading" aria-busy="true" aria-label="Đang tải danh sách biển số">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="skeletonCard" />
              ))}
            </div>
          )}

          {status === 'error' && (
            <p className="alertError" role="alert">
              Không tải được kho biển số. Vui lòng kiểm tra kết nối rồi tải lại trang.
            </p>
          )}

          {status === 'ready' && plates.length === 0 && (
            <div className="emptyBox">
              <p>Chưa có biển số phù hợp với bộ lọc hiện tại.</p>
              <a className="button gold" href="#lien-he">
                <span>Gửi yêu cầu tìm biển riêng</span>
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            </div>
          )}

          {status === 'ready' && plates.length > 0 && (
            <HomePlateStrip plates={plates} />
          )}

          <div className="inventoryFoot">
            <span>
              Đang hiển thị <b>{plates.length}</b> trong <b>{total.toLocaleString('vi-VN')}</b> biển số
            </span>
            <Link className="button outline" href="/plates">
              <span>Khám phá thêm</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>

        </div>
      </section>
      )}

      {homeMiddleBanners.length > 0 && !hiddenSections.has('banner') && (
        <div className="wrap homePageMiddleBanner">
          <BannerSlider
            banners={homeMiddleBanners}
            position="HOME_MIDDLE"
            autoPlay={sliderConfig.autoPlay}
            intervalMs={sliderConfig.intervalMs}
          />
        </div>
      )}

      {!hiddenSections.has('process') && (
      <section className="process wrap" id="quy-trinh">
        <div className="processIntro">
          <div className="eyebrow">
            <span /> ĐỒNG HÀNH CÙNG BẠN
          </div>
          <h2>
            Từ lựa chọn
            <br />
            đến <em>an tâm sở hữu.</em>
          </h2>
          <p>Mỗi bước đều có người đồng hành, thông tin rõ ràng và tư vấn theo đúng quy định pháp lý hiện hành.</p>
          <a className="button navy" href="#lien-he">
            <span>Bắt đầu trò chuyện</span>
            <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
        <div className="steps">
          <div className="step">
            <span>01</span>
            <div>
              <b>Chia sẻ điều bạn tìm</b>
              <p>Dãy số yêu thích, tỉnh thành, ngân sách hoặc ý nghĩa mong muốn.</p>
            </div>
            <span className="stepIcon">
              <Search size={20} aria-hidden="true" />
            </span>
          </div>
          <div className="step">
            <span>02</span>
            <div>
              <b>Nhận lựa chọn phù hợp</b>
              <p>Đội ngũ tuyển chọn, kiểm tra trùng lặp và phân tích thông tin tham khảo từng biển số.</p>
            </div>
            <span className="stepIcon">
              <Sparkles size={20} aria-hidden="true" />
            </span>
          </div>
          <div className="step">
            <span>03</span>
            <div>
              <b>Rõ ràng trước mỗi quyết định</b>
              <p>Xác minh điều kiện pháp lý, hồ sơ và hướng dẫn thủ tục theo quy định hiện hành.</p>
            </div>
            <span className="stepIcon">
              <CheckCircle2 size={20} aria-hidden="true" />
            </span>
          </div>
        </div>
      </section>
      )}

      {branches.length > 0 && !hiddenSections.has('branches') && (
        <section id="diem-ho-tro" className="wrap homePageBranches">
          <div className="sectionHead" style={{ marginBottom: '18px' }}>
            <div>
              <div className="eyebrow"><span /> HỆ THỐNG CHI NHÁNH</div>
              <h2>Điểm hỗ trợ <em>trực tiếp</em></h2>
            </div>
            <Link className="textLink" href="/gioi-thieu">
              <span>Xem chi tiết</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <div className="autoGrid">
            {branches.map((br) => (
              <a key={br.id} className="surfaceCard homeBranchMapLink"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(br.address)}`}
                target="_blank" rel="noopener noreferrer"
                aria-label={`Mở Google Maps trong tab mới cho ${br.name}, ${br.address}`}>
                <b>{br.name}<MapPin size={17} aria-hidden="true" /></b>
                <p style={{ margin: '0 0 6px', fontSize: '14px' }}>{br.address}</p>
                <small>Hotline: {br.hotline}</small>
              </a>
            ))}
          </div>
        </section>
      )}

      {!hiddenSections.has('consultation') && (
      <section className="contact" id="lien-he">
        <div className="wrap contactInner">
          <div>
            <div className="eyebrow">
              <span /> BẠN ĐANG TÌM MỘT CON SỐ?
            </div>
            <h2>
              Hãy để chúng tôi
              <br />
              <em>tìm cùng bạn.</em>
            </h2>
            <p>Để lại thông tin dãy số mong muốn, chuyên viên sẽ liên hệ tư vấn minh bạch theo nhu cầu của bạn.</p>
          </div>
          <form className="contactForm" onSubmit={submitConsultation}>
            <label>
              Họ và tên *
              <input name="name" placeholder="Nguyễn Văn A" required minLength={2} />
            </label>
            <label>
              Số điện thoại *
              <input name="phone" type="tel" inputMode="numeric" autoComplete="tel" placeholder="0912345678" required pattern="[0-9]{10}" title="Vui lòng nhập đúng 10 chữ số, ví dụ 0912345678." />
            </label>
            <label className="fullSpan">
              Bạn đang tìm gì?
              <textarea name="message" placeholder="Dãy số, tỉnh thành, loại xe hoặc ngân sách mong muốn…" rows={3} />
            </label>
            <div className="fullSpan" id="turnstile-widget" aria-label="Xác minh CAPTCHA" />
            <button className="button gold fullSpan" type="submit" disabled={busy}>
              <span>{busy ? 'Đang gửi…' : 'Gửi yêu cầu tư vấn'}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
            <small className="contactNote" role={message.includes('Vui lòng') || message.includes('Không') || message.includes('chưa') ? 'alert' : 'status'} aria-live="polite">
              {message || 'Chúng tôi chỉ sử dụng thông tin để liên hệ tư vấn theo yêu cầu của bạn.'}
            </small>
          </form>
        </div>
      </section>
      )}

      {toast && (
        <div className="toastBanner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </main >
      <SiteFooter />
    </>
  );
}
