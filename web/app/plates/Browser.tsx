'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, LayoutGrid, List, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../_components/SiteChrome';
import { PlateCard, PlateCardItem } from '../_components/PlateCard';
import { BannerSlider, PublicBanner } from '../_components/BannerSlider';
import { parseSliderConfig, SliderConfig } from '../_lib/bannerConfig';
import { optionalAuthFetch } from '../_lib/apiFetch';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

type Category = { slug: string; name: string; _count: { maps: number } };
type Province = { id: string; name: string; slug: string; codes: { code: string }[] };
type Filters = {
  q: string;
  province: string;
  vehicleType: string;
  category: string;
  series: string;
  startsWith: string;
  endsWith: string;
  includeDigits: string;
  excludeDigits: string;
  knots: string;
  element: string;
  vip: string;
  status: string;
  minPrice: string;
  maxPrice: string;
  sort: string;
  page: number;
};

const empty: Filters = {
  q: '',
  province: '',
  vehicleType: '',
  category: '',
  series: '',
  startsWith: '',
  endsWith: '',
  includeDigits: '',
  excludeDigits: '',
  knots: '',
  element: '',
  vip: '',
  status: 'AVAILABLE',
  minPrice: '',
  maxPrice: '',
  sort: 'newest',
  page: 1,
};

function filtersFromSearch(search: string): Filters {
  const params = new URLSearchParams(search);
  return {
    ...empty,
    q: params.get('q') ?? '',
    province: params.get('province') ?? '',
    vehicleType: params.get('vehicleType') ?? '',
    category: params.get('category') ?? '',
    series: params.get('series') ?? '',
    startsWith: params.get('startsWith') ?? '',
    endsWith: params.get('endsWith') ?? '',
    includeDigits: params.get('includeDigits') ?? '',
    excludeDigits: params.get('excludeDigits') ?? '',
    knots: params.get('knots') ?? '',
    element: params.get('element') ?? '',
    vip: params.get('vip') ?? '',
    status: params.get('status') ?? 'AVAILABLE',
    minPrice: params.get('minPrice') ?? '',
    maxPrice: params.get('maxPrice') ?? '',
    sort: params.get('sort') ?? 'newest',
    page: Math.max(1, Number(params.get('page') || 1)),
  };
}

export default function PlateBrowser({ search }: { search: string }) {
  const [initial] = useState(() => filtersFromSearch(search));
  const [filters, setFilters] = useState<Filters>(initial);
  const [categories, setCategories] = useState<Category[]>([]);
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [items, setItems] = useState<PlateCardItem[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showFiltersMobile, setShowFiltersMobile] = useState(() =>
    Object.entries(initial).some(([key, value]) => key !== 'page' && value !== empty[key as keyof Filters]),
  );
  const [compare, setCompare] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [inventoryBanners, setInventoryBanners] = useState<PublicBanner[]>([]);
  const [sliderConfig, setSliderConfig] = useState<SliderConfig>({ autoPlay: true, intervalMs: 5000 });
  const [toast, setToast] = useState('');
  const [formVersion, setFormVersion] = useState(0);
  const [provinceValue, setProvinceValue] = useState(initial.province);
  const [categoryValue, setCategoryValue] = useState(initial.category);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const provinceLabel = provinces.find((province) =>
    province.slug === provinceValue || province.codes.some(({ code }) => code === provinceValue),
  )?.name;

  async function load(next: Filters, writeUrl = true) {
    setFilters(next);
    setState('loading');
    const params = new URLSearchParams({ page: String(next.page), limit: '12', sort: next.sort });
    for (const [k, v] of Object.entries(next)) {
      if (v && k !== 'page' && k !== 'sort') params.set(k, String(v));
    }
    try {
      const r = await fetch(`${API}/plates?${params}`, { cache: 'no-store' });
      if (!r.ok) throw new Error();
      const d = await r.json();
      setItems(d.items ?? []);
      setTotal(d.total ?? 0);
      setPages(Math.max(d.pages ?? 1, 1));
      setState('ready');
      if (writeUrl) {
        const url = new URL(window.location.href);
        url.search = params.toString();
        window.history.replaceState({}, '', url);
      }
    } catch {
      setState('error');
    }
  }

  useEffect(() => {
    void fetch(`${API}/plates/categories`).then((r) => (r.ok ? r.json() : [])).then(setCategories).catch(() => {});
    void fetch(`${API}/public/provinces`).then((r) => (r.ok ? r.json() : [])).then(setProvinces).catch(() => {});
    void fetch(`${API}/banners?position=INVENTORY_TOP`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (Array.isArray(rows)) setInventoryBanners(rows);
      })
      .catch(() => {});
    void fetch(`${API}/public/settings`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .then((st) => setSliderConfig(parseSliderConfig(st as Record<string, string>)))
      .catch(() => {});

    try {
      const localFavs = JSON.parse(localStorage.getItem('kbs_favorites') || '[]') as string[];
      if (Array.isArray(localFavs)) setFavorites(new Set(localFavs));
    } catch {
      // ignore storage errors
    }

    void optionalAuthFetch('/account/favorites')
      .then((r) => (r.ok ? r.json() : null))
      .then((rows: { plate: { slug: string } }[] | null) => {
        if (Array.isArray(rows)) setFavorites(new Set(rows.map((x) => x.plate.slug)));
      })
      .catch(() => {});

    void load(initial, false);
  }, [initial]);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setShowFiltersMobile(false);
    void load({
      q: String(f.get('q') ?? '').trim(),
      province: String(f.get('province') ?? '').trim(),
      vehicleType: String(f.get('vehicleType') ?? ''),
      category: String(f.get('category') ?? ''),
      series: String(f.get('series') ?? '').trim(),
      startsWith: String(f.get('startsWith') ?? '').trim(),
      endsWith: String(f.get('endsWith') ?? '').trim(),
      includeDigits: String(f.get('includeDigits') ?? '').trim(),
      excludeDigits: String(f.get('excludeDigits') ?? '').trim(),
      knots: String(f.get('knots') ?? ''),
      element: String(f.get('element') ?? ''),
      vip: String(f.get('vip') ?? ''),
      status: String(f.get('status') ?? 'AVAILABLE'),
      minPrice: String(f.get('minPrice') ?? ''),
      maxPrice: String(f.get('maxPrice') ?? ''),
      sort: String(f.get('sort') ?? 'newest'),
      page: 1,
    });
  }

  async function toggleFav(plate: PlateCardItem) {
    const active = favorites.has(plate.slug);
    const next = new Set(favorites);
    if (active) next.delete(plate.slug);
    else next.add(plate.slug);
    setFavorites(next);
    try {
      localStorage.setItem('kbs_favorites', JSON.stringify([...next]));
    } catch {
      // ignore
    }
    setToast(active ? `Đã bỏ ${plate.number} khỏi yêu thích.` : `Đã lưu ${plate.number} vào yêu thích.`);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2800);
    await optionalAuthFetch(`/account/favorites/${plate.slug}`, {
      method: active ? 'DELETE' : 'POST',
    }).catch(() => {});
  }

  function toggleCompare(slug: string) {
    setCompare((old) => (old.includes(slug) ? old.filter((s) => s !== slug) : old.length < 4 ? [...old, slug] : old));
  }

  return (
    <>
      <SiteHeader favCount={favorites.size} activeHref={
        filters.vip === 'true' ? '/plates?vip=true'
          : ['CAR', 'MOTORBIKE'].includes(filters.vehicleType) ? `/plates?vehicleType=${filters.vehicleType}`
          : '/plates'
      } />
      <main id="main-content" tabIndex={-1} className="inventoryPage">
        <div className="wrap inventoryContent">
          {inventoryBanners.length > 0 && (
            <BannerSlider
              banners={inventoryBanners}
              position="INVENTORY_TOP"
              autoPlay={sliderConfig.autoPlay}
              intervalMs={sliderConfig.intervalMs}
            />
          )}
        <h1>
          Tìm chiếc số <em>đúng gu.</em>
        </h1>
        <p className="inventoryLead">
          Nhập <code>12345</code> để tìm biển chứa dãy số 12345, <code>*888</code> để tìm biển đuôi 888 hoặc <code>68*</code> để tìm dãy số bắt đầu bằng 68.
        </p>

        <button
          type="button"
          className="button outline mobileFilterToggle"
          onClick={() => setShowFiltersMobile((v) => !v)}
          aria-expanded={showFiltersMobile}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          <span>{showFiltersMobile ? 'Ẩn bộ lọc nâng cao' : 'Mở bộ lọc nâng cao'}</span>
        </button>

        <div className="inventoryLayout">
          <form
            key={formVersion}
            className={showFiltersMobile ? 'filterPanel' : 'filterPanel filterPanelHidden'}
            onSubmit={submit}
          >
            <h2>Bộ lọc nâng cao</h2>
            <label>
              Từ khóa / Wildcard
              <input name="q" defaultValue={filters.q} placeholder="Ví dụ: *888 để tìm biển đuôi 888" />
            </label>
            <label>
              Tỉnh thành
              <select name="province" value={provinceValue} onChange={(event) => setProvinceValue(event.target.value)}>
                <option value="">Tất cả tỉnh thành</option>
                {provinceValue && !provinces.some(({ name }) => name === provinceValue) && (
                  <option value={provinceValue}>
                    {provinceLabel ? `${provinceLabel} (${provinceValue})` : provinceValue}
                  </option>
                )}
                {provinces.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name} ({p.codes.map((c) => c.code).join(', ')})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Phương tiện
              <select name="vehicleType" defaultValue={filters.vehicleType}>
                <option value="">Tất cả</option>
                <option value="CAR">Ô tô</option>
                <option value="MOTORBIKE">Xe máy</option>
              </select>
            </label>
            <label>
              Danh mục
              <select name="category" value={categoryValue} onChange={(event) => setCategoryValue(event.target.value)}>
                <option value="">Tất cả danh mục</option>
                {categoryValue && !categories.some(({ slug }) => slug === categoryValue) && (
                  <option value={categoryValue}>{categoryValue}</option>
                )}
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="filterPair">
              <label>
                Số đầu
                <input name="startsWith" defaultValue={filters.startsWith} placeholder="51K" />
              </label>
              <label>
                Số đuôi
                <input name="endsWith" defaultValue={filters.endsWith} placeholder="888" />
              </label>
            </div>
            <div className="filterPair">
              <label>
                Phải có số
                <input name="includeDigits" defaultValue={filters.includeDigits} placeholder="68" />
              </label>
              <label>
                Tránh số
                <input name="excludeDigits" defaultValue={filters.excludeDigits} placeholder="47" />
              </label>
            </div>
            <div className="filterPair">
              <label>
                Giá từ (VNĐ)
                <input name="minPrice" type="number" min="0" defaultValue={filters.minPrice} />
              </label>
              <label>
                Giá đến (VNĐ)
                <input name="maxPrice" type="number" min="0" defaultValue={filters.maxPrice} />
              </label>
            </div>
            <div className="filterPair filterPairWide">
              <label>
                Số nút
                <select name="knots" defaultValue={filters.knots}>
                  <option value="">Tất cả</option>
                  {[9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((k) => (
                    <option key={k} value={String(k)}>
                      {k} nút
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Trạng thái
                <select name="status" defaultValue={filters.status}>
                  <option value="AVAILABLE">Đang khả dụng</option>
                  <option value="SOLD">Đã giao dịch</option>
                </select>
              </label>
            </div>
            <div className="filterPair filterPairWide">
              <label>
                Seri biển
                <input name="series" defaultValue={filters.series} placeholder="K, A, T1" />
              </label>
              <label>
                Ngũ hành (tham khảo)
                <select name="element" defaultValue={filters.element}>
                  <option value="">Tất cả mệnh</option>
                  <option value="KIM">Mệnh Kim</option>
                  <option value="MOC">Mệnh Mộc</option>
                  <option value="THUY">Mệnh Thủy</option>
                  <option value="HOA">Mệnh Hỏa</option>
                  <option value="THO">Mệnh Thổ</option>
                </select>
              </label>
            </div>
            <label>
              Biển VIP
              <select name="vip" defaultValue={filters.vip}>
                <option value="">Tất cả</option>
                <option value="true">Chỉ biển VIP</option>
                <option value="false">Biển phổ thông</option>
              </select>
            </label>
            <label>
              Sắp xếp
              <select name="sort" defaultValue={filters.sort}>
                <option value="newest">Mới cập nhật</option>
                <option value="relevance">Phù hợp nhất</option>
                <option value="oldest">Cũ nhất</option>
                <option value="price_asc">Giá tăng dần</option>
                <option value="price_desc">Giá giảm dần</option>
                <option value="views">Lượt xem nhiều</option>
                <option value="favorites">Quan tâm nhiều</option>
              </select>
            </label>
            <button className="button crimson" type="submit">
              <span>Áp dụng bộ lọc</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
            <button
              className="resetFilters"
              type="button"
              onClick={() => {
                setProvinceValue(empty.province);
                setCategoryValue(empty.category);
                setFormVersion((version) => version + 1);
                void load(empty);
              }}
            >
              <RotateCcw size={15} aria-hidden="true" />
              <span>Xóa bộ lọc</span>
            </button>
          </form>

          <section className="resultPanel">
            <div className="resultHeading">
              <div>
                <b>{total.toLocaleString('vi-VN')} biển số</b>
                <small>
                  Trang {filters.page} / {pages}
                </small>
              </div>
              <div className="viewSwitcher" role="group" aria-label="Chế độ hiển thị">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Hiển thị dạng lưới"
                  aria-pressed={viewMode === 'grid'}
                  className={viewMode === 'grid' ? 'viewBtn viewBtnActive' : 'viewBtn'}
                >
                  <LayoutGrid size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="Hiển thị dạng danh sách"
                  aria-pressed={viewMode === 'list'}
                  className={viewMode === 'list' ? 'viewBtn viewBtnActive' : 'viewBtn'}
                >
                  <List size={14} aria-hidden="true" />
                </button>
              </div>
            </div>

            {state === 'loading' && (
              <div className="browseGrid" aria-busy="true">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="skeletonCard" />
                ))}
              </div>
            )}

            {state === 'error' && (
              <p className="alertError" role="alert">
                Không tải được kho biển số. Kiểm tra kết nối API rồi thử lại.
              </p>
            )}

            {state === 'ready' && !items.length && (
              <div className="emptyBox">
                <b>Không tìm thấy biển số phù hợp với bộ lọc hiện tại.</b>
                <p>Hãy thử nới lỏng điều kiện tìm kiếm hoặc gửi yêu cầu để chúng tôi tìm giúp bạn.</p>
                <a className="button gold" href="/lien-he">
                  <span>Đặt tìm biển số theo yêu cầu</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </a>
              </div>
            )}

            {state === 'ready' && items.length > 0 && (
              <div className={viewMode === 'grid' ? 'browseGrid' : 'browseList'}>
                {items.map((p, idx) => (
                  <PlateCard
                    key={p.id}
                    plate={p}
                    index={idx}
                    layout={viewMode}
                    discountBesidePrice
                    isFavorite={favorites.has(p.slug)}
                    isCompared={compare.includes(p.slug)}
                    onToggleFavorite={(item) => void toggleFav(item)}
                    onToggleCompare={toggleCompare}
                  />
                ))}
              </div>
            )}

            {pages > 1 && (
              <nav className="pager" aria-label="Phân trang">
                <button
                  type="button"
                  disabled={filters.page <= 1 || state === 'loading'}
                  onClick={() => void load({ ...filters, page: filters.page - 1 })}
                >
                  <ArrowLeft size={15} aria-hidden="true" />
                  <span>Trang trước</span>
                </button>
                <span>
                  {filters.page} / {pages}
                </span>
                <button
                  type="button"
                  disabled={filters.page >= pages || state === 'loading'}
                  onClick={() => void load({ ...filters, page: filters.page + 1 })}
                >
                  <span>Trang tiếp</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </nav>
            )}
          </section>
        </div>

        {compare.length > 0 && (
          <div className="compareBar">
            <span>Đang chọn {compare.length}/4 biển số</span>
            <button type="button" className="compareBarClear" onClick={() => setCompare([])}>
              Xóa
            </button>
            {compare.length > 1 && (
              <a className="button gold" href={`/compare?slugs=${encodeURIComponent(compare.join(','))}`}>
                <span>So sánh ngay</span>
                <ArrowRight size={15} aria-hidden="true" />
              </a>
            )}
          </div>
        )}
      </div>

      {toast && (
        <div className="toastBanner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
      </main>
      <SiteFooter />
    </>
  );
}
