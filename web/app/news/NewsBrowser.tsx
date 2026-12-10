'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eye,
  MessageSquareText,
  Newspaper,
  Search,
  Star,
  Tag,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import { BannerSlider, PublicBanner } from '../_components/BannerSlider';
import { resolveBannerImageSrc } from '../_lib/bannerImage';
import { SliderConfig } from '../_lib/bannerConfig';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export type PublicPostItem = {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  thumbnailUrl?: string | null;
  tags?: string | null;
  authorName?: string | null;
  featured?: boolean;
  views?: number;
  createdAt: string;
  publishedAt?: string | null;
  effectiveDate?: string;
  category?: { id: string; slug: string; name: string } | null;
};

export type PublicPostCategory = {
  id: string;
  slug: string;
  name: string;
  _count?: { posts: number };
};

export function NewsBrowser({
  initialItems,
  initialTotal,
  initialPages,
  initialCategories,
  initialTags,
  mostRead = [],
  promoBanners = [],
  sliderConfig = { autoPlay: true, intervalMs: 5000 },
}: {
  initialItems: PublicPostItem[];
  initialTotal: number;
  initialPages: number;
  initialCategories: PublicPostCategory[];
  initialTags: { name: string; count: number }[];
  mostRead?: PublicPostItem[];
  promoBanners?: PublicBanner[];
  sliderConfig?: SliderConfig;
}) {
  const [items, setItems] = useState<PublicPostItem[]>(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [pages, setPages] = useState(initialPages);
  const [categories, setCategories] = useState<PublicPostCategory[]>(initialCategories);
  const [popularTags, setPopularTags] = useState<{ name: string; count: number }[]>(initialTags);

  const [q, setQ] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<'latest' | 'featured' | 'views'>('latest');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  const fetchPosts = useCallback(
    async (opts: { q: string; category: string; tag: string; sort: string; page: number }) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(opts.page),
          limit: '10',
          sort: opts.sort,
        });
        if (opts.q.trim()) params.set('q', opts.q.trim());
        if (opts.category) params.set('category', opts.category);
        if (opts.tag) params.set('tag', opts.tag);
        const res = await fetch(`${API}/posts?${params.toString()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          items: PublicPostItem[];
          total: number;
          pages: number;
          categories?: PublicPostCategory[];
          popularTags?: { name: string; count: number }[];
        };
        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
        setPages(data.pages ?? 1);
        if (data.categories) setCategories(data.categories);
        if (data.popularTags) setPopularTags(data.popularTags);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const urlQ = sp.get('q') ?? '';
    const urlCat = sp.get('category') ?? '';
    const urlTag = sp.get('tag') ?? '';
    const urlSort = (sp.get('sort') as 'latest' | 'featured' | 'views') || 'latest';
    const urlPage = Math.max(1, Number.parseInt(sp.get('page') ?? '1', 10) || 1);
    if (urlQ || urlCat || urlTag || urlSort !== 'latest' || urlPage > 1) {
      setQ(urlQ);
      setSearchInput(urlQ);
      setCategory(urlCat);
      setTag(urlTag);
      setSort(urlSort);
      setPage(urlPage);
      void fetchPosts({ q: urlQ, category: urlCat, tag: urlTag, sort: urlSort, page: urlPage });
    }
  }, [fetchPosts]);

  function applyFilter(next: Partial<{ q: string; category: string; tag: string; sort: 'latest' | 'featured' | 'views'; page: number }>) {
    const merged = {
      q: next.q ?? q,
      category: next.category ?? category,
      tag: next.tag ?? tag,
      sort: next.sort ?? sort,
      page: next.page ?? 1,
    };
    setQ(merged.q);
    setCategory(merged.category);
    setTag(merged.tag);
    setSort(merged.sort);
    setPage(merged.page);

    const url = new URL(window.location.href);
    if (merged.q) url.searchParams.set('q', merged.q); else url.searchParams.delete('q');
    if (merged.category) url.searchParams.set('category', merged.category); else url.searchParams.delete('category');
    if (merged.tag) url.searchParams.set('tag', merged.tag); else url.searchParams.delete('tag');
    if (merged.sort !== 'latest') url.searchParams.set('sort', merged.sort); else url.searchParams.delete('sort');
    if (merged.page > 1) url.searchParams.set('page', String(merged.page)); else url.searchParams.delete('page');
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);

    void fetchPosts(merged);
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    applyFilter({ q: searchInput, page: 1 });
  }

  const isDefaultFrontPage = !q && !category && !tag && page === 1 && items.length > 0;
  const heroPost = isDefaultFrontPage ? items[0] : null;
  const subLeadPosts = isDefaultFrontPage && items.length >= 3 ? items.slice(1, 3) : [];
  const feedItems = isDefaultFrontPage
    ? (items.length >= 3 ? items.slice(3) : items.slice(1))
    : items;

  return (
    <div className="newsBrowserWrap">
      <div className="newsFilterBar">
        <div className="newsCatTabs" role="tablist" aria-label="Chuyên mục tin tức">
          <button
            type="button"
            role="tab"
            aria-selected={category === ''}
            className={category === '' ? 'newsCatTab newsCatTabActive' : 'newsCatTab'}
            onClick={() => applyFilter({ category: '', page: 1 })}
          >
            Trang nhất
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.slug}
              className={category === cat.slug ? 'newsCatTab newsCatTabActive' : 'newsCatTab'}
              onClick={() => applyFilter({ category: cat.slug, page: 1 })}
            >
              <span>{cat.name}</span>
              {typeof cat._count?.posts === 'number' && <small>({cat._count.posts})</small>}
            </button>
          ))}
        </div>

        <div className="newsSearchControls">
          <form onSubmit={submitSearch} className="newsSearchForm">
            <Search size={16} aria-hidden="true" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm bài viết…"
              aria-label="Tìm kiếm bài viết"
            />
            {searchInput && (
              <button
                type="button"
                className="newsClearBtn"
                onClick={() => {
                  setSearchInput('');
                  applyFilter({ q: '', page: 1 });
                }}
                aria-label="Xóa từ khóa tìm kiếm"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
            <button type="submit" className="button crimson">
              Tìm
            </button>
          </form>

          <label className="newsSortLabel">
            <span>Xếp theo:</span>
            <select
              value={sort}
              onChange={(e) => applyFilter({ sort: e.target.value as 'latest' | 'featured' | 'views', page: 1 })}
              aria-label="Sắp xếp bài viết"
            >
              <option value="latest">Mới nhất</option>
              <option value="featured">Nổi bật</option>
              <option value="views">Đọc nhiều</option>
            </select>
          </label>
        </div>
      </div>

      {(tag || q || category) && (
        <div className="newsActiveFilters">
          <span>Kết quả ({total} bài viết):</span>
          {tag && (
            <button type="button" className="chipLink" onClick={() => applyFilter({ tag: '', page: 1 })}>
              <span>Thẻ: #{tag}</span>
              <X size={13} aria-hidden="true" />
            </button>
          )}
          {q && (
            <button
              type="button"
              className="chipLink"
              onClick={() => {
                setSearchInput('');
                applyFilter({ q: '', page: 1 });
              }}
            >
              <span>Từ khóa: &ldquo;{q}&rdquo;</span>
              <X size={13} aria-hidden="true" />
            </button>
          )}
          {category && (
            <button type="button" className="chipLink" onClick={() => applyFilter({ category: '', page: 1 })}>
              <span>Chuyên mục: {categories.find((c) => c.slug === category)?.name ?? category}</span>
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {loading && <p role="status">Đang tải bài viết…</p>}

      <div className="newsPaperLayout">
        <div className="newsPaperMain">
          {heroPost && (
            <article className="newsHeroFeature">
              <Link href={`/news/${heroPost.slug}`} className="newsHeroMedia">
                {heroPost.thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={resolveBannerImageSrc(heroPost.thumbnailUrl)} alt={heroPost.title} />
                ) : (
                  <div className="newsThumbFallback" aria-hidden="true">
                    <Newspaper size={40} />
                  </div>
                )}
              </Link>
              <div className="newsHeroBody">
                <div className="newsCardMeta">
                  <span className="newsCatBadge">{heroPost.category?.name ?? 'Tiêu điểm'}</span>
                  {heroPost.featured && (
                    <span className="newsFeaturedBadge">
                      <Star size={12} aria-hidden="true" />
                      <span>Tin tiêu điểm</span>
                    </span>
                  )}
                  <span>
                    <Calendar size={12} aria-hidden="true" />
                    {new Date(heroPost.effectiveDate ?? heroPost.publishedAt ?? heroPost.createdAt).toLocaleDateString('vi-VN')}
                  </span>
                </div>
                <h2>
                  <Link href={`/news/${heroPost.slug}`}>{heroPost.title}</Link>
                </h2>
                {heroPost.excerpt && <p>{heroPost.excerpt}</p>}
                <div className="newsHeroFoot">
                  <small>
                    <User size={13} aria-hidden="true" />
                    <span>{heroPost.authorName || 'Ban Biên Tập'}</span>
                    {typeof heroPost.views === 'number' && (
                      <>
                        <span>·</span>
                        <Eye size={13} aria-hidden="true" />
                        <span>{heroPost.views.toLocaleString('vi-VN')} lượt đọc</span>
                      </>
                    )}
                  </small>
                  <Link className="textLink" href={`/news/${heroPost.slug}`}>
                    <span>Đọc bài viết</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </article>
          )}

          {subLeadPosts.length > 0 && (
            <div className="newsSubLeadGrid">
              {subLeadPosts.map((p) => (
                <article key={p.slug} className="newsCard newsCardWithCover">
                  <Link href={`/news/${p.slug}`} className="newsCardCover">
                    {p.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={resolveBannerImageSrc(p.thumbnailUrl)} alt={p.title} loading="lazy" />
                    ) : (
                      <div className="newsThumbFallback" aria-hidden="true">
                        <Newspaper size={28} />
                      </div>
                    )}
                  </Link>
                  <div className="newsCardContent">
                    <div className="newsCardMeta">
                      <span className="newsCatBadge">{p.category?.name ?? 'Kiến thức'}</span>
                      <span>
                        <Calendar size={12} aria-hidden="true" />
                        {new Date(p.effectiveDate ?? p.publishedAt ?? p.createdAt).toLocaleDateString('vi-VN')}
                      </span>
                    </div>
                    <h3>
                      <Link href={`/news/${p.slug}`}>{p.title}</Link>
                    </h3>
                    {p.excerpt && <p>{p.excerpt}</p>}
                  </div>
                </article>
              ))}
            </div>
          )}

          {feedItems.length > 0 ? (
            <div className="newsStreamList">
              {feedItems.map((p) => (
                <article key={p.slug} className="newsStreamItem">
                  <Link href={`/news/${p.slug}`} className="newsStreamThumb">
                    {p.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={resolveBannerImageSrc(p.thumbnailUrl)} alt={p.title} loading="lazy" />
                    ) : (
                      <div className="newsThumbFallback" aria-hidden="true">
                        <Newspaper size={26} />
                      </div>
                    )}
                  </Link>
                  <div className="newsStreamBody">
                    <div className="newsCardMeta">
                      <span className="newsCatBadge">{p.category?.name ?? 'Kiến thức'}</span>
                      {p.featured && (
                        <span className="newsFeaturedBadge">
                          <Star size={11} aria-hidden="true" />
                          <span>Nổi bật</span>
                        </span>
                      )}
                      <span>
                        <Calendar size={12} aria-hidden="true" />
                        {new Date(p.effectiveDate ?? p.publishedAt ?? p.createdAt).toLocaleDateString('vi-VN')}
                      </span>
                      {typeof p.views === 'number' && (
                        <span>
                          <Eye size={12} aria-hidden="true" />
                          {p.views.toLocaleString('vi-VN')}
                        </span>
                      )}
                    </div>
                    <h3>
                      <Link href={`/news/${p.slug}`}>{p.title}</Link>
                    </h3>
                    {p.excerpt && <p>{p.excerpt}</p>}
                    <Link className="textLink" href={`/news/${p.slug}`}>
                      <span>Đọc tiếp</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : !heroPost ? (
            <div className="emptyBox">
              <b>Chưa có bài viết phù hợp.</b>
              <p>Quản trị viên có thể soạn và xuất bản bài viết mới tại trang quản trị Tin tức.</p>
              <button
                type="button"
                className="button navy"
                onClick={() => {
                  setSearchInput('');
                  applyFilter({ q: '', category: '', tag: '', page: 1 });
                }}
              >
                Xem tất cả bài viết
              </button>
            </div>
          ) : null}

          {pages > 1 && (
            <nav className="newsPagination" aria-label="Phân trang tin tức">
              <button
                type="button"
                className="button outline"
                disabled={page <= 1 || loading}
                onClick={() => applyFilter({ page: page - 1 })}
              >
                <ChevronLeft size={16} aria-hidden="true" />
                <span>Trang trước</span>
              </button>
              <span>
                Trang <b>{page}</b> / {pages}
              </span>
              <button
                type="button"
                className="button outline"
                disabled={page >= pages || loading}
                onClick={() => applyFilter({ page: page + 1 })}
              >
                <span>Trang sau</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </nav>
          )}
        </div>

        <aside className="newsSidebar" aria-label="Cột thông tin bổ trợ">
          {mostRead.length > 0 && (
            <section className="newsSidebarBox">
              <h2 className="newsSidebarHeading">
                <TrendingUp size={16} aria-hidden="true" />
                <span>Đọc nhiều nhất</span>
              </h2>
              <ol className="newsRankedList">
                {mostRead.map((m, i) => (
                  <li key={m.slug}>
                    <span className="newsRankNum">{String(i + 1).padStart(2, '0')}</span>
                    <div>
                      <Link href={`/news/${m.slug}`}>{m.title}</Link>
                      <small>{m.category?.name ?? 'Tin tức'}</small>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {popularTags.length > 0 && (
            <section className="newsSidebarBox" aria-label="Chủ đề quan tâm">
              <h2 className="newsSidebarHeading">
                <Tag size={16} aria-hidden="true" />
                <span>Chủ đề nổi bật</span>
              </h2>
              <div className="newsTagsList">
                {popularTags.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    className={tag === t.name ? 'chipLink chipLinkActive' : 'chipLink'}
                    onClick={() => applyFilter({ tag: tag === t.name ? '' : t.name, page: 1 })}
                  >
                    #{t.name} ({t.count})
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="newsSidebarBox" aria-labelledby="news-help-heading">
            <h2 className="newsSidebarHeading" id="news-help-heading">Thông tin &amp; hỗ trợ</h2>
            <div className="newsHelpLinks">
              <Link href="/gioi-thieu">
                <span className="newsHelpIcon"><Building2 size={19} aria-hidden="true" /></span>
                <span><strong>Giới thiệu</strong><small>Tìm hiểu về chúng tôi và hệ thống chi nhánh</small></span>
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <Link href="/lien-he">
                <span className="newsHelpIcon"><MessageSquareText size={19} aria-hidden="true" /></span>
                <span><strong>Liên hệ</strong><small>Gửi yêu cầu và nhận tư vấn</small></span>
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
          </section>

          {promoBanners.length > 0 && (
            <BannerSlider
              banners={promoBanners}
              position="SIDEBAR_PROMO"
              autoPlay={sliderConfig.autoPlay}
              intervalMs={sliderConfig.intervalMs}
            />
          )}
        </aside>
      </div>
    </div>
  );
}
