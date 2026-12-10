import test from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AdminOpsService } from './admin-ops';
import { ContentService } from './content';
import { computeEffectivePostState, PostsService, sanitizePostHtml, slugifyPost } from './posts';

test('sanitizePostHtml preserves rich editorial elements (tables, images, links, YouTube embed) while stripping XSS', () => {
  const dirty = `
    <h2>Hướng dẫn sang tên</h2>
    <script>alert("xss")</script>
    <p onclick="evil()">Nội dung <strong>quan trọng</strong> với <a href="/plates/51k-88888" onmouseover="bad()">biển 51K-888.88</a></p>
    <a href="javascript:alert(1)">Link doc</a>
    <img src="/api/posts/media/test.webp" alt="Minh hoa" onerror="alert(2)" />
    <div class="postVideoEmbed evilClass"><iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"></iframe></div>
    <iframe src="https://evil.example.com/phish"></iframe>
    <table><thead><tr><th>Mục</th><th>Ghi chú</th></tr></thead><tbody><tr><td>Lệ phí</td><td>Theo quy định</td></tr></tbody></table>
  `;
  const clean = sanitizePostHtml(dirty);

  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('onclick='), false);
  assert.equal(clean.includes('onmouseover='), false);
  assert.equal(clean.includes('onerror='), false);
  assert.equal(clean.includes('javascript:'), false);
  assert.equal(clean.includes('evil.example.com'), false);
  assert.equal(clean.includes('evilClass'), false);

  assert.ok(clean.includes('<h2>Hướng dẫn sang tên</h2>'));
  assert.ok(clean.includes('<strong>quan trọng</strong>'));
  assert.ok(clean.includes('href="/plates/51k-88888"'));
  assert.ok(clean.includes('src="/api/posts/media/test.webp"'));
  assert.ok(clean.includes('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'));
  assert.ok(clean.includes('class="postVideoEmbed"'));
  assert.ok(clean.includes('<table><thead><tr><th>Mục</th>'));
});

test('PostsService enforces RBAC posts.publish and executes full Draft -> Publish -> Public -> Hide/Sync lifecycle', async () => {
  type Row = Record<string, unknown> & {
    id: string;
    slug: string;
    title: string;
    status: string;
    published: boolean;
    featured: boolean;
    sortOrder: number;
    views: number;
    categoryId: string | null;
    scheduledAt: Date | null;
    publishedAt: Date | null;
    deletedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  };
  const posts: Row[] = [];
  const categories = [{ id: 'cat-1', slug: 'thu-tuc-phap-ly', name: 'Thủ tục & Pháp lý', sortOrder: 1, active: true }];
  let cacheInvalidations = 0;

  const mockDb = {
    $transaction: async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[]),
    userRole: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        where.userId === 'admin-1'
          ? [{ roleId: 'role-pub', role: { slug: 'content' } }]
          : [{ roleId: 'role-edit', role: { slug: 'editor' } }],
    },
    rolePermission: {
      findMany: async ({ where }: { where: { roleId: { in: string[] } } }) =>
        where.roleId.in.includes('role-pub')
          ? [{ permission: { key: 'posts.publish' } }]
          : [{ permission: { key: 'posts.create' } }],
    },
    postCategory: {
      findMany: async () => categories.map((c) => ({ ...c, _count: { posts: posts.filter((p) => p.categoryId === c.id && p.published && !p.deletedAt).length } })),
    },
    post: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        return (
          posts.find((p) => {
            if (where.slug && p.slug !== where.slug) return false;
            if (where.id && typeof where.id === 'string' && p.id !== where.id) return false;
            if (where.id && typeof where.id === 'object' && 'not' in (where.id as Record<string, unknown>) && p.id === (where.id as { not: string }).not) return false;
            if (where.deletedAt === null && p.deletedAt !== null) return false;
            if (Array.isArray(where.OR)) {
              const now = new Date();
              const ok = where.OR.some((cond: Record<string, unknown>) => {
                if (cond.status === 'PUBLISHED') return p.status === 'PUBLISHED';
                if (cond.status === 'SCHEDULED') return p.status === 'SCHEDULED' && (!p.scheduledAt || p.scheduledAt <= now);
                return false;
              });
              if (!ok) return false;
            }
            return true;
          }) ?? null
        );
      },
      findUnique: async ({ where }: { where: { id: string } }) => posts.find((p) => p.id === where.id) ?? null,
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        return posts
          .filter((p) => {
            if (where.deletedAt === null && p.deletedAt !== null) return false;
            if (where.status && typeof where.status === 'string' && p.status !== where.status) return false;
            if (Array.isArray(where.OR)) {
              const now = new Date();
              const ok = where.OR.some((cond: Record<string, unknown>) => {
                if (cond.status === 'PUBLISHED') return p.status === 'PUBLISHED';
                if (cond.status === 'SCHEDULED') return p.status === 'SCHEDULED' && (!p.scheduledAt || p.scheduledAt <= now);
                return false;
              });
              if (!ok) return false;
            }
            return true;
          })
          .map((p) => ({ ...p, category: categories.find((c) => c.id === p.categoryId) ?? null }));
      },
      count: async ({ where }: { where: Record<string, unknown> }) => {
        return posts.filter((p) => {
          if (where.deletedAt === null && p.deletedAt !== null) return false;
          if (where.status && typeof where.status === 'string' && p.status !== where.status) return false;
          if (where.featured === true && !p.featured) return false;
          if (Array.isArray(where.OR)) {
            const now = new Date();
            const ok = where.OR.some((cond: Record<string, unknown>) => {
              if (cond.status === 'PUBLISHED') return p.status === 'PUBLISHED';
              if (cond.status === 'SCHEDULED') return p.status === 'SCHEDULED' && (!p.scheduledAt || p.scheduledAt <= now);
              return false;
            });
            if (!ok) return false;
          }
          return true;
        }).length;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date();
        const row: Row = {
          id: `post-${posts.length + 1}`,
          slug: String(data.slug),
          title: String(data.title),
          excerpt: data.excerpt ?? null,
          content: data.content ?? '',
          thumbnailUrl: data.thumbnailUrl ?? null,
          ogImageUrl: data.ogImageUrl ?? null,
          tags: data.tags ?? null,
          authorName: data.authorName ?? null,
          seoTitle: data.seoTitle ?? null,
          metaDescription: data.metaDescription ?? null,
          categoryId: (data.categoryId as string | null) ?? null,
          status: String(data.status ?? 'DRAFT'),
          published: Boolean(data.published),
          featured: Boolean(data.featured),
          sortOrder: Number(data.sortOrder ?? 0),
          views: 0,
          scheduledAt: (data.scheduledAt as Date | null) ?? null,
          publishedAt: (data.publishedAt as Date | null) ?? null,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        posts.push(row);
        return { ...row, category: categories.find((c) => c.id === row.categoryId) ?? null };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const idx = posts.findIndex((p) => p.id === where.id);
        if (idx < 0) throw { code: 'P2025' };
        const next = { ...posts[idx], ...data, updatedAt: new Date() };
        if (data.views && typeof data.views === 'object' && 'increment' in (data.views as Record<string, number>)) {
          next.views = posts[idx].views + (data.views as { increment: number }).increment;
        }
        posts[idx] = next;
        return { ...next, category: categories.find((c) => c.id === next.categoryId) ?? null };
      },
    },
    activityLog: { create: async () => ({}) },
    setting: {
      findMany: async () => [{ key: 'homeNewsConfig', value: { enabled: true, heading: 'Tin tức', limit: 4, layout: 'spotlight', filter: 'latest', categorySlug: '' } }],
      upsert: async ({ create }: { create: { value: unknown } }) => create,
    },
  };

  const cacheMock = { invalidateCatalog: async () => { cacheInvalidations++; } };
  const service = new PostsService(mockDb as never, cacheMock as never);
  const ops = new AdminOpsService(mockDb as never, cacheMock as never);
  const content = new ContentService(mockDb as never);

  const authorOnly = { id: 'staff-1', email: 'author@kho.vn', roles: ['editor'] };
  const publisher = { id: 'admin-1', email: 'admin@kho.vn', roles: ['content'] };

  // 1. Staff without posts.publish cannot publish directly
  await assert.rejects(
    () =>
      service.savePost(
        undefined,
        { title: 'Thủ tục sang tên biển định danh', content: '<p>Chi tiết</p>', status: 'PUBLISHED' } as never,
        authorOnly,
      ),
    ForbiddenException,
  );

  // 2. Save Draft -> hidden from public homepage/news list
  const draft = await service.savePost(
    undefined,
    {
      title: 'Thủ tục sang tên biển định danh 2026',
      content: '<p>Nội dung hướng dẫn sang tên chuẩn pháp lý.</p>',
      categoryId: 'cat-1',
      authorName: 'Ban Biên Tập',
      tags: 'định danh, sang tên',
      status: 'DRAFT',
      featured: true,
    } as never,
    authorOnly,
  );
  assert.equal(draft.slug, slugifyPost('Thủ tục sang tên biển định danh 2026'));
  assert.equal(draft.effectiveState.publicVisible, false);

  const publicBeforePublish = await service.publicList({ page: 1, limit: 10, sort: 'latest' } as never);
  assert.equal(publicBeforePublish.total, 0);

  // 3. Publish -> immediately appears in publicList & publicDetail + increments view
  const published = await service.quickStatus(draft.id, { status: 'PUBLISHED' }, publisher);
  assert.equal(published.status, 'PUBLISHED');
  assert.equal(published.effectiveState.publicVisible, true);

  const publicAfterPublish = await service.publicList({ page: 1, limit: 10, sort: 'latest' } as never);
  assert.equal(publicAfterPublish.total, 1);
  assert.equal(publicAfterPublish.items[0].slug, draft.slug);

  const detail = await service.publicDetail(draft.slug);
  assert.equal(detail.authorName, 'Ban Biên Tập');
  await service.recordPublicView(draft.slug);
  assert.equal(posts[0].views, 1);

  // 4. Duplicate creates clean DRAFT copy
  const dup = await service.duplicate(draft.id, publisher);
  assert.equal(dup.status, 'DRAFT');
  assert.notEqual(dup.slug, draft.slug);

  // 5. Hide original -> disappears from public site immediately
  await service.quickStatus(draft.id, { status: 'HIDDEN' }, publisher);
  await assert.rejects(() => service.publicDetail(draft.slug), NotFoundException);
  const publicAfterHide = await service.publicList({ page: 1, limit: 10, sort: 'latest' } as never);
  assert.equal(publicAfterHide.total, 0);

  // 6. Scheduled state check & HomeNewsConfig setting validation
  const futureDate = new Date(Date.now() + 86_400_000);
  assert.equal(computeEffectivePostState({ status: 'SCHEDULED', scheduledAt: futureDate }).publicVisible, false);
  assert.equal(computeEffectivePostState({ status: 'SCHEDULED', scheduledAt: new Date(Date.now() - 60_000) }).publicVisible, true);

  await ops.saveSettings(
    { homeNewsConfig: { enabled: true, heading: 'Tin tức & Kiến thức', limit: 5, layout: 'spotlight', filter: 'featured', categorySlug: '' } },
    publisher,
  );
  const pubSettings = await content.publicSettings();
  assert.ok(pubSettings.homeNewsConfig);
  assert.ok(cacheInvalidations >= 4);
});
