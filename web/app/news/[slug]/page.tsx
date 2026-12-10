import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, Calendar, Clock, Eye, Newspaper, Star, Tag, User } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../../_components/SiteChrome';
import { resolveBannerImageSrc } from '../../_lib/bannerImage';
import { PostShareBar, PostViewed } from './NewsDetailClient';

const API = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export const dynamic = 'force-dynamic';

type RelatedPost = {
  slug: string;
  title: string;
  excerpt?: string | null;
  thumbnailUrl?: string | null;
  createdAt: string;
  publishedAt?: string | null;
  effectiveDate?: string;
  category?: { name: string; slug: string } | null;
};

type PostDetail = {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content: string;
  thumbnailUrl?: string | null;
  ogImageUrl?: string | null;
  tags?: string | null;
  authorName?: string | null;
  seoTitle?: string | null;
  metaDescription?: string | null;
  featured?: boolean;
  views?: number;
  createdAt: string;
  updatedAt?: string;
  publishedAt?: string | null;
  effectiveDate?: string;
  category: { id: string; slug: string; name: string } | null;
  related?: RelatedPost[];
};

async function getPost(slug: string): Promise<PostDetail | null> {
  try {
    const r = await fetch(`${API}/posts/${encodeURIComponent(slug)}`, { cache: 'no-store' });
    return r.ok ? r.json() : null;
  } catch {
    return null;
  }
}

function estimateReadingMinutes(html: string): number {
  const words = html
    .replace(/<[^>]+>/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) {
    return {
      title: 'Không tìm thấy bài viết | Kho Biển Số Đẹp',
      description: 'Tin tức và kiến thức tham khảo về biển số.',
    };
  }
  const title = post.seoTitle?.trim() || `${post.title} | Kho Biển Số Đẹp`;
  const description = post.metaDescription?.trim() || post.excerpt || 'Tin tức và kiến thức tham khảo về biển số.';
  const rawImg = post.ogImageUrl || post.thumbnailUrl || '';
  const image = rawImg ? resolveBannerImageSrc(rawImg) : undefined;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'article',
      url: `${SITE}/news/${encodeURIComponent(post.slug)}`,
      ...(image ? { images: [{ url: image }] } : {}),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

async function getMostRead(): Promise<RelatedPost[]> {
  try {
    const r = await fetch(`${API}/posts?limit=5&sort=views`, { cache: 'no-store' });
    if (!r.ok) return [];
    const data = await r.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export default async function NewsDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [post, mostRead] = await Promise.all([getPost(slug), getMostRead()]);
  if (!post) notFound();

  const displayDate = post.effectiveDate ?? post.publishedAt ?? post.createdAt;
  const readMins = estimateReadingMinutes(post.content);
  const tagItems = (post.tags ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const coverSrc = post.thumbnailUrl ? resolveBannerImageSrc(post.thumbnailUrl) : '';
  const isHtmlContent = /<[a-z][\s\S]*>/i.test(post.content);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: post.title,
    description: post.metaDescription || post.excerpt || post.title,
    datePublished: displayDate,
    dateModified: post.updatedAt || displayDate,
    author: { '@type': 'Person', name: post.authorName || 'Ban Biên Tập Kho Biển Số Đẹp' },
    ...(coverSrc ? { image: [coverSrc] } : {}),
    mainEntityOfPage: `${SITE}/news/${encodeURIComponent(post.slug)}`,
  };

  return (
    <>
      <SiteHeader activeHref="/news" />
      <PostViewed slug={post.slug} />
      <main id="main-content" tabIndex={-1}>
        <div className="wrap newsArticleLayout">
        <article className="newsDetail">
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

          <nav className="newsBreadcrumb" aria-label="Đường dẫn bài viết">
            <Link href="/">Trang chủ</Link>
            <span aria-hidden="true">/</span>
            <Link href="/news">Tin tức &amp; Kiến thức</Link>
            {post.category && (
              <>
                <span aria-hidden="true">/</span>
                <Link href={`/news?category=${encodeURIComponent(post.category.slug)}`}>{post.category.name}</Link>
              </>
            )}
          </nav>

          <div className="newsDetailMetaRow">
            <span className="newsCatBadge">{post.category?.name ?? 'Kiến thức'}</span>
            {post.featured && (
              <span className="newsFeaturedBadge">
                <Star size={12} aria-hidden="true" />
                <span>Bài viết nổi bật</span>
              </span>
            )}
            <span>
              <Calendar size={14} aria-hidden="true" />
              {new Date(displayDate).toLocaleDateString('vi-VN')}
            </span>
            <span>
              <User size={14} aria-hidden="true" />
              {post.authorName || 'Ban Biên Tập'}
            </span>
            <span>
              <Clock size={14} aria-hidden="true" />
              {readMins} phút đọc
            </span>
            {typeof post.views === 'number' && (
              <span>
                <Eye size={14} aria-hidden="true" />
                {post.views.toLocaleString('vi-VN')} lượt đọc
              </span>
            )}
          </div>

          <h1>{post.title}</h1>
          {post.excerpt && <p className="newsExcerpt">{post.excerpt}</p>}

          {coverSrc && (
            <figure className="newsDetailCover">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={coverSrc} alt={post.title} />
            </figure>
          )}

          {isHtmlContent ? (
            <div className="newsRichBody" dangerouslySetInnerHTML={{ __html: post.content }} />
          ) : (
            <div className="newsBody">{post.content}</div>
          )}

          {tagItems.length > 0 && (
            <div className="newsDetailTags" aria-label="Thẻ bài viết">
              <Tag size={14} aria-hidden="true" />
              {tagItems.map((t) => (
                <Link key={t} className="chipLink" href={`/news?tag=${encodeURIComponent(t)}`}>
                  #{t}
                </Link>
              ))}
            </div>
          )}

          <PostShareBar title={post.title} />

          <section className="newsCtaBox" aria-label="Hỗ trợ tư vấn biển số">
            <div>
              <b>Cần tư vấn tìm biển số đẹp hoặc thủ tục định danh?</b>
              <p>Đội ngũ chuyên viên hỗ trợ kiểm tra hồ sơ, phong thủy và hướng dẫn quy trình pháp lý minh bạch.</p>
            </div>
            <div className="newsCtaActions">
              <Link className="button crimson" href="/plates">
                <span>Khám phá kho biển số</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <Link className="button outline" href="/lien-he">
                <span>Liên hệ tư vấn</span>
              </Link>
            </div>
          </section>

          {post.related && post.related.length > 0 && (
            <section className="relatedSection">
              <div className="sectionHead">
                <div>
                  <div className="eyebrow">
                    <span /> ĐỌC TIẾP
                  </div>
                  <h2>
                    Bài viết <em>liên quan</em>
                  </h2>
                </div>
                <Link className="textLink" href="/news">
                  <span>Xem tất cả</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
              <div className="newsGrid">
                {post.related.map((r) => (
                  <article key={r.slug} className="newsCard newsCardWithCover">
                    <Link href={`/news/${r.slug}`} className="newsCardCover">
                      {r.thumbnailUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={resolveBannerImageSrc(r.thumbnailUrl)} alt={r.title} loading="lazy" />
                      ) : (
                        <div className="newsThumbFallback" aria-hidden="true">
                          <Newspaper size={26} />
                        </div>
                      )}
                    </Link>
                    <div className="newsCardContent">
                      <small>
                        {r.category?.name ?? 'Kiến thức'} ·{' '}
                        {new Date(r.effectiveDate ?? r.publishedAt ?? r.createdAt).toLocaleDateString('vi-VN')}
                      </small>
                      <h3>
                        <Link href={`/news/${r.slug}`}>{r.title}</Link>
                      </h3>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </article>

        <aside className="newsSidebar newsDetailSidebar" aria-label="Bài viết nổi bật và công cụ">
          {mostRead.length > 0 && (
            <section className="newsSidebarBox">
              <h2 className="newsSidebarHeading">
                <Newspaper size={16} aria-hidden="true" />
                <span>Tin đọc nhiều</span>
              </h2>
              <ol className="newsRankedList">
                {mostRead.filter((m) => m.slug !== post.slug).slice(0, 5).map((m, i) => (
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
          <section className="newsSidebarBox">
            <h2 className="newsSidebarHeading">
              <Star size={16} aria-hidden="true" />
              <span>Tiện ích tra cứu</span>
            </h2>
            <div style={{ display: 'grid', gap: '8px' }}>
              <Link className="button crimson" href="/plates">
                <span>Tìm biển số theo yêu cầu</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <Link className="button outline" href="/phong-thuy">
                <span>Tra cứu phong thủy biển số</span>
              </Link>
            </div>
          </section>
        </aside>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
