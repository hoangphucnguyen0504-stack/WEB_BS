import type { MetadataRoute } from 'next';
import { connection } from 'next/server';

const API = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: SITE, lastModified: new Date(), changeFrequency: 'daily', priority: 1 },
    { url: `${SITE}/plates`, lastModified: new Date(), changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE}/phong-thuy`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE}/news`, lastModified: new Date(), changeFrequency: 'daily', priority: 0.8 },
    { url: `${SITE}/gioi-thieu`, lastModified: new Date(), changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE}/lien-he`, lastModified: new Date(), changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE}/chinh-sach`, lastModified: new Date(), changeFrequency: 'monthly', priority: 0.5 },
  ];

  try {
    const [platesRes, postsRes] = await Promise.all([
      fetch(`${API}/plates/sitemap`, { next: { revalidate: 3600 } }),
      fetch(`${API}/posts`, { next: { revalidate: 3600 } }),
    ]);

    const plateEntries: MetadataRoute.Sitemap = platesRes.ok
      ? ((await platesRes.json()) as { slug: string; updatedAt: string }[]).map((p) => ({
          url: `${SITE}/plates/${encodeURIComponent(p.slug)}`,
          lastModified: new Date(p.updatedAt),
          changeFrequency: 'weekly' as const,
          priority: 0.7,
        }))
      : [];

    const postsPayload = postsRes.ok ? await postsRes.json() : [];
    const postList = Array.isArray(postsPayload)
      ? (postsPayload as { slug: string; updatedAt?: string; createdAt: string }[])
      : ((postsPayload as { items?: { slug: string; updatedAt?: string; createdAt: string }[] }).items ?? []);
    const postEntries: MetadataRoute.Sitemap = postList.map((post) => ({
      url: `${SITE}/news/${encodeURIComponent(post.slug)}`,
      lastModified: new Date(post.updatedAt ?? post.createdAt),
      changeFrequency: 'weekly' as const,
      priority: 0.6,
    }));

    return [...staticRoutes, ...plateEntries, ...postEntries];
  } catch {
    return staticRoutes;
  }
}
