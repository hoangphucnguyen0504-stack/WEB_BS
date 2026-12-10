import { cache } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { SiteFooter, SiteHeader } from '../../_components/SiteChrome';
import { SOLD_PLATES_PATH, SOLD_PLATES_TITLE, SoldPlateArticle, type SoldPlateEntry } from '../../_components/SoldPlateArticle';

const API = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

const loadArticle = cache(async (slug: string): Promise<(SoldPlateEntry & { content: string }) | null> => {
  const response = await fetch(`${API}/sold-plates/${encodeURIComponent(slug)}`, { cache: 'no-store' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Không tải được bài viết biển số đã giao dịch');
  return response.json();
});

type ArticlePageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: ArticlePageProps) {
  const article = await loadArticle((await params).slug);
  return { title: article?.title ?? SOLD_PLATES_TITLE };
}

export default async function SoldPlatePage({ params }: ArticlePageProps) {
  const article = await loadArticle((await params).slug);
  if (!article) notFound();
  return (
    <>
      <SiteHeader activeHref={SOLD_PLATES_PATH} />
      <main id="main-content" className="wrap soldArchive" tabIndex={-1}>
        <Link href={SOLD_PLATES_PATH} className="soldBack"><ArrowLeft size={17} aria-hidden="true" /> {SOLD_PLATES_TITLE}</Link>
        <SoldPlateArticle article={article} />
      </main>
      <SiteFooter />
    </>
  );
}
