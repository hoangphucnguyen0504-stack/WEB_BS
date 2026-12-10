import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsBooleanString,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Response } from 'express';
import { PostStatus } from '@prisma/client';
import { PrismaService } from './prisma';
import { RedisService } from './redis';
import { AccessGuard, CurrentPrincipal, PermissionGuard, Principal, RequirePermissions } from './auth';
import { RateLimit, RateLimitGuard } from './rate-limit';
import { optimizeAndSaveImageBuffer } from './banner-upload';

export type PostStatusValue = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'HIDDEN';

export function slugifyPost(text: string, fallback = 'bai-viet'): string {
  const cleaned = text
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160)
    .replace(/-+$/, '');
  return cleaned.length >= 2 ? cleaned : fallback;
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSafeMediaOrLinkUrl(url: string, allowRelative = true): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (allowRelative && (trimmed.startsWith('/') || trimmed.startsWith('#'))) return true;
  return /^https?:\/\//i.test(trimmed);
}

function isAllowedIframeSrc(url: string): boolean {
  const trimmed = url.trim();
  return (
    /^https:\/\/(www\.)?youtube\.com\/embed\/[a-zA-Z0-9_-]+/i.test(trimmed) ||
    /^https:\/\/www\.youtube-nocookie\.com\/embed\/[a-zA-Z0-9_-]+/i.test(trimmed) ||
    /^https:\/\/player\.vimeo\.com\/video\/\d+/i.test(trimmed)
  );
}

const ALLOWED_TAGS = new Set([
  'h2',
  'h3',
  'h4',
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a',
  'img',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'figure',
  'figcaption',
  'hr',
  'pre',
  'code',
  'div',
  'span',
  'iframe',
  'video',
  'source',
]);

const ALLOWED_DIV_CLASSES = new Set(['postVideoEmbed', 'postTableWrap']);

export function sanitizePostHtml(rawInput: string): string {
  const raw = rawInput.trim();
  if (!raw) return '';
  const hasHtml = /<[a-z][\s\S]*>/i.test(raw);
  const normalized = hasHtml
    ? raw
    : raw
        .split(/\r?\n\s*\r?\n/)
        .map((para) => `<p>${para.replace(/\r?\n/g, '<br />')}</p>`)
        .join('');

  const withoutDangerousBlocks = normalized
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '')
    .replace(/<form[\s\S]*?<\/form>/gi, '');

  return withoutDangerousBlocks.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (fullMatch, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (fullMatch.startsWith('</')) return `</${tag}>`;

    const cleanAttrs: string[] = [];
    const attrRegex = /([a-zA-Z0-9_-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let match: RegExpExecArray | null;
    while ((match = attrRegex.exec(rawAttrs)) !== null) {
      const attrName = match[1].toLowerCase();
      const attrValue = (match[2] ?? match[3] ?? match[4] ?? '').trim();
      if (attrName.startsWith('on') || attrName === 'style') continue;

      if (tag === 'a') {
        if (attrName === 'href' && isSafeMediaOrLinkUrl(attrValue, true)) {
          const safeHref = attrValue.replace(/"/g, '&quot;');
          cleanAttrs.push(`href="${safeHref}"`);
          if (/^https?:\/\//i.test(attrValue)) {
            cleanAttrs.push('target="_blank" rel="noopener noreferrer"');
          }
        }
      } else if (tag === 'img') {
        if (attrName === 'src' && isSafeMediaOrLinkUrl(attrValue, true)) {
          cleanAttrs.push(`src="${attrValue.replace(/"/g, '&quot;')}"`);
        } else if (attrName === 'alt' || attrName === 'title') {
          cleanAttrs.push(`${attrName}="${attrValue.replace(/"/g, '&quot;')}"`);
        }
      } else if (tag === 'iframe') {
        if (attrName === 'src') {
          if (!isAllowedIframeSrc(attrValue)) return '';
          cleanAttrs.push(`src="${attrValue.replace(/"/g, '&quot;')}"`);
          cleanAttrs.push('allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"');
        } else if (attrName === 'title') {
          cleanAttrs.push(`title="${attrValue.replace(/"/g, '&quot;')}"`);
        }
      } else if (tag === 'video') {
        if (attrName === 'src' && isSafeMediaOrLinkUrl(attrValue, true)) {
          cleanAttrs.push(`src="${attrValue.replace(/"/g, '&quot;')}"`);
        } else if (attrName === 'controls' || attrName === 'playsinline') {
          cleanAttrs.push(attrName);
        }
      } else if (tag === 'source') {
        if (attrName === 'src' && isSafeMediaOrLinkUrl(attrValue, true)) {
          cleanAttrs.push(`src="${attrValue.replace(/"/g, '&quot;')}"`);
        } else if (attrName === 'type' && /^video\/(mp4|webm|ogg)$/i.test(attrValue)) {
          cleanAttrs.push(`type="${attrValue}"`);
        }
      } else if (tag === 'div' && attrName === 'class') {
        const safeClasses = attrValue
          .split(/\s+/)
          .filter((cls) => ALLOWED_DIV_CLASSES.has(cls));
        if (safeClasses.length > 0) cleanAttrs.push(`class="${safeClasses.join(' ')}"`);
      } else if ((tag === 'th' || tag === 'td') && (attrName === 'colspan' || attrName === 'rowspan')) {
        const num = Number.parseInt(attrValue, 10);
        if (Number.isFinite(num) && num >= 1 && num <= 20) cleanAttrs.push(`${attrName}="${num}"`);
      }
    }

    if (tag === 'iframe' && !cleanAttrs.some((a) => a.startsWith('src='))) return '';
    if (tag === 'img' && !cleanAttrs.some((a) => a.startsWith('src='))) return '';
    if (tag === 'video' && !cleanAttrs.includes('controls')) cleanAttrs.push('controls');

    const voidTag = tag === 'br' || tag === 'hr' || tag === 'img' || tag === 'source';
    const attrStr = cleanAttrs.length ? ` ${cleanAttrs.join(' ')}` : '';
    return voidTag ? `<${tag}${attrStr} />` : `<${tag}${attrStr}>`;
  });
}

export function computeEffectivePostState(
  post: {
    status: PostStatusValue;
    scheduledAt?: Date | string | null;
    deletedAt?: Date | string | null;
  },
  now = new Date(),
) {
  if (post.deletedAt) {
    return { displayStatus: 'DELETED', statusLabel: 'Đã xóa mềm', publicVisible: false };
  }
  if (post.status === 'HIDDEN') {
    return { displayStatus: 'HIDDEN', statusLabel: 'Đang ẩn', publicVisible: false };
  }
  if (post.status === 'DRAFT') {
    return { displayStatus: 'DRAFT', statusLabel: 'Bản nháp', publicVisible: false };
  }
  if (post.status === 'SCHEDULED') {
    const sched = post.scheduledAt ? new Date(post.scheduledAt) : null;
    if (sched && sched > now) {
      return { displayStatus: 'SCHEDULED', statusLabel: 'Chờ tới lịch', publicVisible: false };
    }
    return { displayStatus: 'LIVE', statusLabel: 'Đã xuất bản (theo lịch)', publicVisible: true };
  }
  return { displayStatus: 'LIVE', statusLabel: 'Đang hiển thị', publicVisible: true };
}

class PublicPostQueryDto {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() tag?: string;
  @IsOptional() @IsBooleanString() featured?: string;
  @IsOptional() @IsIn(['latest', 'featured', 'views']) sort = 'latest';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(48) limit = 12;
}

class AdminPostQueryDto {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsIn(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN', 'ALL']) status?: string;
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() @IsBooleanString() featured?: string;
  @IsOptional() @IsIn(['active', 'deleted', 'all']) deleted = 'active';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}

class PostCategoryDto {
  @IsString() @Length(2, 120) name!: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) slug?: string;
  @IsOptional() @IsString() @Length(0, 300) description?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(9999) sortOrder = 0;
  @IsOptional() @IsBoolean() active = true;
}

class SavePostDto {
  @IsString() @Length(3, 200) title!: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) slug?: string;
  @IsOptional() @IsString() @Length(0, 500) excerpt?: string;
  @IsString() @Length(1, 120000) content!: string;
  @IsOptional() @IsString() @Matches(/^$|^(\/|https:\/\/)/) thumbnailUrl?: string;
  @IsOptional() @IsString() @Matches(/^$|^(\/|https:\/\/)/) ogImageUrl?: string;
  @IsOptional() @IsString() @Length(0, 255) tags?: string;
  @IsOptional() @IsString() @Length(0, 120) authorName?: string;
  @IsOptional() @IsString() @Length(0, 200) seoTitle?: string;
  @IsOptional() @IsString() @Length(0, 500) metaDescription?: string;
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() @IsIn(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN']) status?: PostStatusValue;
  @IsOptional() @IsBoolean() published?: boolean;
  @IsOptional() @IsBoolean() featured?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(9999) sortOrder?: number;
  @IsOptional() @IsISO8601() publishedAt?: string;
  @IsOptional() @IsISO8601() scheduledAt?: string;
}

class QuickPostStatusDto {
  @IsIn(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN']) status!: PostStatusValue;
  @IsOptional() @IsISO8601() scheduledAt?: string;
}

class PostReorderItemDto {
  @IsString() id!: string;
  @Type(() => Number) @IsInt() @Min(0) sortOrder!: number;
}

class ReorderPostsDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => PostReorderItemDto) items!: PostReorderItemDto[];
}

@Injectable()
export class PostsService {
  constructor(private db: PrismaService, private cache: RedisService) {}

  private async ensurePublishPermission(principal: Principal) {
    if (!this.db.userRole?.findMany || !this.db.rolePermission?.findMany) return;
    const roleLinks = await this.db.userRole.findMany({
      where: { userId: principal.id },
      select: { roleId: true, role: { select: { slug: true } } },
    });
    if (roleLinks.some((r) => r.role.slug === 'super-admin')) return;
    const grants = await this.db.rolePermission.findMany({
      where: { roleId: { in: roleLinks.map((r) => r.roleId) } },
      select: { permission: { select: { key: true } } },
    });
    const keys = new Set(grants.map((g) => g.permission.key));
    if (!keys.has('posts.publish')) {
      throw new ForbiddenException('Tài khoản chỉ được lưu nháp; cần quyền posts.publish để xuất bản hoặc lên lịch bài viết');
    }
  }

  private async ensureUniqueSlug(baseSlug: string, excludeId?: string): Promise<string> {
    let candidate = slugifyPost(baseSlug);
    let suffix = 2;
    while (true) {
      const conflict = await this.db.post.findFirst({
        where: { slug: candidate, ...(excludeId ? { id: { not: excludeId } } : {}) },
        select: { id: true },
      });
      if (!conflict) return candidate;
      const tail = `-${suffix++}`;
      candidate = `${slugifyPost(baseSlug).slice(0, 175 - tail.length)}${tail}`;
    }
  }

  async publicList(query: PublicPostQueryDto) {
    const now = new Date();
    const where: Record<string, unknown> = {
      deletedAt: null,
      OR: [
        { status: 'PUBLISHED' },
        { status: 'SCHEDULED', scheduledAt: { lte: now } },
      ],
    };

    const andClauses: Record<string, unknown>[] = [];
    if (query.category?.trim()) {
      andClauses.push({ category: { slug: query.category.trim(), active: true } });
    }
    if (query.tag?.trim()) {
      andClauses.push({ tags: { contains: query.tag.trim() } });
    }
    if (query.featured === 'true') {
      andClauses.push({ featured: true });
    }
    if (query.q?.trim()) {
      const q = query.q.trim();
      andClauses.push({
        OR: [
          { title: { contains: q } },
          { excerpt: { contains: q } },
          { tags: { contains: q } },
          { authorName: { contains: q } },
        ],
      });
    }
    if (andClauses.length) where.AND = andClauses;

    const orderBy =
      query.sort === 'views'
        ? [{ views: 'desc' as const }, { publishedAt: 'desc' as const }, { createdAt: 'desc' as const }]
        : query.sort === 'featured'
          ? [{ featured: 'desc' as const }, { sortOrder: 'asc' as const }, { publishedAt: 'desc' as const }, { createdAt: 'desc' as const }]
          : [{ sortOrder: 'asc' as const }, { publishedAt: 'desc' as const }, { createdAt: 'desc' as const }];

    const [items, total, categories, tagRows] = await this.db.$transaction([
      this.db.post.findMany({
        where,
        include: { category: { select: { id: true, slug: true, name: true } } },
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.db.post.count({ where }),
      this.db.postCategory.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: {
          _count: {
            select: {
              posts: {
                where: {
                  deletedAt: null,
                  OR: [{ status: 'PUBLISHED' }, { status: 'SCHEDULED', scheduledAt: { lte: now } }],
                },
              },
            },
          },
        },
      }),
      this.db.post.findMany({
        where: {
          deletedAt: null,
          tags: { not: null },
          OR: [{ status: 'PUBLISHED' }, { status: 'SCHEDULED', scheduledAt: { lte: now } }],
        },
        select: { tags: true },
        take: 60,
      }),
    ]);

    const tagCounts = new Map<string, number>();
    for (const r of tagRows) {
      for (const rawTag of (r.tags ?? '').split(',')) {
        const t = rawTag.trim();
        if (t) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      }
    }
    const popularTags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name, count]) => ({ name, count }));

    return {
      items: items.map((p) => ({
        ...p,
        effectiveDate: p.publishedAt ?? p.scheduledAt ?? p.createdAt,
      })),
      total,
      page: query.page,
      pages: Math.max(1, Math.ceil(total / query.limit)),
      categories,
      popularTags,
    };
  }

  publicCategories() {
    const now = new Date();
    return this.db.postCategory.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: {
            posts: {
              where: {
                deletedAt: null,
                OR: [{ status: 'PUBLISHED' }, { status: 'SCHEDULED', scheduledAt: { lte: now } }],
              },
            },
          },
        },
      },
    });
  }

  async publicDetail(slug: string) {
    const now = new Date();
    const post = await this.db.post.findFirst({
      where: {
        slug,
        deletedAt: null,
        OR: [{ status: 'PUBLISHED' }, { status: 'SCHEDULED', scheduledAt: { lte: now } }],
      },
      include: { category: { select: { id: true, slug: true, name: true } } },
    });
    if (!post) throw new NotFoundException('Không tìm thấy bài viết');

    const related = await this.db.post.findMany({
      where: {
        id: { not: post.id },
        deletedAt: null,
        OR: [{ status: 'PUBLISHED' }, { status: 'SCHEDULED', scheduledAt: { lte: now } }],
        ...(post.categoryId ? { categoryId: post.categoryId } : {}),
      },
      include: { category: { select: { id: true, slug: true, name: true } } },
      take: 4,
      orderBy: [{ featured: 'desc' }, { publishedAt: 'desc' }, { createdAt: 'desc' }],
    });

    return {
      ...post,
      effectiveDate: post.publishedAt ?? post.scheduledAt ?? post.createdAt,
      related: related.map((r) => ({
        ...r,
        effectiveDate: r.publishedAt ?? r.scheduledAt ?? r.createdAt,
      })),
    };
  }

  async recordPublicView(slug: string) {
    const now = new Date();
    const post = await this.db.post.findFirst({
      where: {
        slug,
        deletedAt: null,
        OR: [{ status: 'PUBLISHED' }, { status: 'SCHEDULED', scheduledAt: { lte: now } }],
      },
      select: { id: true },
    });
    if (!post) throw new NotFoundException('Không tìm thấy bài viết');
    await this.db.post.update({ where: { id: post.id }, data: { views: { increment: 1 } } });
    return { ok: true };
  }

  async adminList(query: AdminPostQueryDto) {
    const where: Record<string, unknown> = {};
    if (query.deleted === 'active') where.deletedAt = null;
    else if (query.deleted === 'deleted') where.deletedAt = { not: null };

    if (query.status && query.status !== 'ALL') {
      where.status = query.status as PostStatus;
    }
    if (query.categoryId?.trim()) {
      where.categoryId = query.categoryId.trim();
    }
    if (query.featured === 'true') {
      where.featured = true;
    }
    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { title: { contains: q } },
        { slug: { contains: q } },
        { tags: { contains: q } },
        { authorName: { contains: q } },
      ];
    }

    const [items, total, draft, scheduled, publishedCount, hidden, featuredCount] = await this.db.$transaction([
      this.db.post.findMany({
        where,
        include: {
          category: { select: { id: true, slug: true, name: true } },
          createdBy: { select: { id: true, fullName: true, email: true } },
          updatedBy: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: [{ sortOrder: 'asc' }, { updatedAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.db.post.count({ where }),
      this.db.post.count({ where: { deletedAt: null, status: 'DRAFT' } }),
      this.db.post.count({ where: { deletedAt: null, status: 'SCHEDULED' } }),
      this.db.post.count({ where: { deletedAt: null, status: 'PUBLISHED' } }),
      this.db.post.count({ where: { deletedAt: null, status: 'HIDDEN' } }),
      this.db.post.count({ where: { deletedAt: null, featured: true } }),
    ]);

    const now = new Date();
    return {
      items: items.map((item) => ({
        ...item,
        effectiveState: computeEffectivePostState(item, now),
      })),
      total,
      page: query.page,
      pages: Math.max(1, Math.ceil(total / query.limit)),
      counts: { draft, scheduled, published: publishedCount, hidden, featured: featuredCount },
    };
  }

  adminCategories() {
    return this.db.postCategory.findMany({
      include: { _count: { select: { posts: { where: { deletedAt: null } } } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async saveCategory(id: string | undefined, input: PostCategoryDto, principal: Principal) {
    const slug = input.slug?.trim() || slugifyPost(input.name, 'chuyen-muc');
    const data = {
      name: input.name.trim(),
      slug,
      description: input.description?.trim() || null,
      sortOrder: input.sortOrder ?? 0,
      active: input.active ?? true,
    };
    try {
      const saved = id
        ? await this.db.postCategory.update({ where: { id }, data })
        : await this.db.postCategory.create({ data });
      await this.db.activityLog.create({
        data: {
          userId: principal.id,
          action: id ? 'post_category.update' : 'post_category.create',
          entity: 'post_category',
          entityId: saved.id,
          detail: { name: saved.name, slug: saved.slug },
        },
      });
      await this.cache.invalidateCatalog();
      return saved;
    } catch (error) {
      if ((error as { code?: string }).code === 'P2025') throw new NotFoundException('Không tìm thấy danh mục bài viết');
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Slug danh mục bài viết đã tồn tại');
      throw error;
    }
  }

  async deleteCategory(id: string, principal: Principal) {
    const used = await this.db.post.count({ where: { categoryId: id, deletedAt: null } });
    if (used > 0) {
      throw new ConflictException(`Danh mục đang có ${used} bài viết sử dụng. Vui lòng chuyển bài viết sang danh mục khác trước khi xóa.`);
    }
    try {
      await this.db.postCategory.delete({ where: { id } });
      await this.db.activityLog.create({
        data: { userId: principal.id, action: 'post_category.delete', entity: 'post_category', entityId: id },
      });
      await this.cache.invalidateCatalog();
      return { ok: true };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2025') throw new NotFoundException('Không tìm thấy danh mục bài viết');
      throw error;
    }
  }

  media() {
    return this.db.media.findMany({
      where: { url: { startsWith: '/api/posts/media/' } },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
  }

  async uploadMedia(file: { originalname: string; buffer: Buffer; size: number } | undefined, principal: Principal) {
    const result = await optimizeAndSaveImageBuffer(file, {
      maxWidth: 1600,
      subDir: 'posts',
      prefix: 'post',
      publicPrefix: '/api/posts/media/',
    });
    const media = await this.db.media.create({
      data: {
        fileName: result.fileName,
        mimeType: result.mimeType,
        size: result.optimizedSize,
        url: result.url,
        createdBy: principal.id,
      },
    });
    await this.db.activityLog.create({
      data: {
        userId: principal.id,
        action: 'post.upload',
        entity: 'media',
        entityId: media.id,
        detail: { fileName: result.fileName, originalSize: result.originalSize, optimizedSize: result.optimizedSize },
      },
    });
    return { ...result, id: media.id };
  }

  async savePost(id: string | undefined, input: SavePostDto, principal: Principal) {
    const resolvedStatus: PostStatusValue =
      input.status ?? (input.published ? 'PUBLISHED' : 'DRAFT');

    if (resolvedStatus === 'PUBLISHED' || resolvedStatus === 'SCHEDULED') {
      await this.ensurePublishPermission(principal);
    }

    if (resolvedStatus === 'SCHEDULED' && !input.scheduledAt) {
      throw new BadRequestException('Vui lòng chọn thời gian hẹn giờ xuất bản bài viết');
    }

    const sanitizedHtml = sanitizePostHtml(input.content);
    if (!sanitizedHtml.trim()) {
      throw new BadRequestException('Nội dung bài viết không hợp lệ hoặc trống sau khi kiểm tra an toàn');
    }

    const plainText = stripHtmlToText(sanitizedHtml);
    const title = input.title.trim();
    const excerpt = input.excerpt?.trim() || (plainText ? `${plainText.slice(0, 220)}${plainText.length > 220 ? '…' : ''}` : null);
    const seoTitle = input.seoTitle?.trim() || `${title} | Kho Biển Số Đẹp`.slice(0, 200);
    const metaDescription = input.metaDescription?.trim() || (excerpt ? excerpt.slice(0, 320) : null);

    let existing: { id: string; slug: string; publishedAt: Date | null } | null = null;
    if (id) {
      existing = await this.db.post.findUnique({ where: { id }, select: { id: true, slug: true, publishedAt: true } });
      if (!existing) throw new NotFoundException('Không tìm thấy bài viết');
    }

    const targetSlugBase = input.slug?.trim() || (existing ? existing.slug : slugifyPost(title));
    const slug = await this.ensureUniqueSlug(targetSlugBase, id);

    const parsedScheduled = input.scheduledAt ? new Date(input.scheduledAt) : null;
    const parsedPublishedAt = input.publishedAt
      ? new Date(input.publishedAt)
      : resolvedStatus === 'PUBLISHED'
        ? existing?.publishedAt ?? new Date()
        : resolvedStatus === 'SCHEDULED'
          ? parsedScheduled
          : existing?.publishedAt ?? null;

    const data = {
      slug,
      title,
      excerpt,
      content: sanitizedHtml,
      thumbnailUrl: input.thumbnailUrl?.trim() || null,
      ogImageUrl: input.ogImageUrl?.trim() || null,
      tags: input.tags?.trim() || null,
      authorName: input.authorName?.trim() || null,
      seoTitle,
      metaDescription,
      categoryId: input.categoryId?.trim() || null,
      status: resolvedStatus as PostStatus,
      published: resolvedStatus === 'PUBLISHED',
      featured: input.featured ?? false,
      sortOrder: input.sortOrder ?? 0,
      scheduledAt: parsedScheduled,
      publishedAt: parsedPublishedAt,
      updatedById: principal.id,
      ...(id ? {} : { createdById: principal.id }),
    };

    const saved = id
      ? await this.db.post.update({
          where: { id },
          data,
          include: { category: { select: { id: true, slug: true, name: true } } },
        })
      : await this.db.post.create({
          data,
          include: { category: { select: { id: true, slug: true, name: true } } },
        });

    await this.db.activityLog.create({
      data: {
        userId: principal.id,
        action: id ? 'post.update' : 'post.create',
        entity: 'post',
        entityId: saved.id,
        detail: { title: saved.title, status: saved.status, featured: saved.featured },
      },
    });
    await this.cache.invalidateCatalog();
    return { ...saved, effectiveState: computeEffectivePostState(saved) };
  }

  async quickStatus(id: string, input: QuickPostStatusDto, principal: Principal) {
    if (input.status === 'PUBLISHED' || input.status === 'SCHEDULED') {
      await this.ensurePublishPermission(principal);
    }
    const existing = await this.db.post.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Không tìm thấy bài viết');

    const sched = input.status === 'SCHEDULED' ? (input.scheduledAt ? new Date(input.scheduledAt) : existing.scheduledAt) : null;
    if (input.status === 'SCHEDULED' && !sched) {
      throw new BadRequestException('Bài viết hẹn giờ cần có thời gian xuất bản');
    }

    const updated = await this.db.post.update({
      where: { id },
      data: {
        status: input.status as PostStatus,
        published: input.status === 'PUBLISHED',
        scheduledAt: sched,
        publishedAt: input.status === 'PUBLISHED' ? existing.publishedAt ?? new Date() : existing.publishedAt,
        updatedById: principal.id,
      },
      include: { category: { select: { id: true, slug: true, name: true } } },
    });
    await this.db.activityLog.create({
      data: {
        userId: principal.id,
        action: 'post.status',
        entity: 'post',
        entityId: id,
        detail: { from: existing.status, to: input.status },
      },
    });
    await this.cache.invalidateCatalog();
    return { ...updated, effectiveState: computeEffectivePostState(updated) };
  }

  async toggleFeatured(id: string, principal: Principal) {
    const existing = await this.db.post.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Không tìm thấy bài viết');
    const updated = await this.db.post.update({
      where: { id },
      data: { featured: !existing.featured, updatedById: principal.id },
      include: { category: { select: { id: true, slug: true, name: true } } },
    });
    await this.db.activityLog.create({
      data: {
        userId: principal.id,
        action: 'post.featured',
        entity: 'post',
        entityId: id,
        detail: { featured: updated.featured },
      },
    });
    await this.cache.invalidateCatalog();
    return { ...updated, effectiveState: computeEffectivePostState(updated) };
  }

  async reorderPosts(items: PostReorderItemDto[], principal: Principal) {
    if (!items?.length) return { ok: true };
    await this.db.$transaction(async (tx) => {
      for (const item of items) {
        await tx.post.updateMany({ where: { id: item.id }, data: { sortOrder: item.sortOrder } });
      }
      await tx.activityLog.create({
        data: { userId: principal.id, action: 'post.reorder', entity: 'post', detail: { count: items.length } },
      });
    });
    await this.cache.invalidateCatalog();
    return { ok: true };
  }

  async duplicate(id: string, principal: Principal) {
    const source = await this.db.post.findFirst({ where: { id, deletedAt: null } });
    if (!source) throw new NotFoundException('Không tìm thấy bài viết gốc');

    const slug = await this.ensureUniqueSlug(`${source.slug}-ban-sao`);
    const created = await this.db.post.create({
      data: {
        slug,
        title: `${source.title} (Bản sao)`.slice(0, 200),
        excerpt: source.excerpt,
        content: source.content,
        thumbnailUrl: source.thumbnailUrl,
        ogImageUrl: source.ogImageUrl,
        tags: source.tags,
        authorName: source.authorName,
        seoTitle: source.seoTitle,
        metaDescription: source.metaDescription,
        categoryId: source.categoryId,
        status: 'DRAFT',
        published: false,
        featured: false,
        sortOrder: source.sortOrder,
        createdById: principal.id,
        updatedById: principal.id,
      },
      include: { category: { select: { id: true, slug: true, name: true } } },
    });
    await this.db.activityLog.create({
      data: { userId: principal.id, action: 'post.duplicate', entity: 'post', entityId: created.id, detail: { sourceId: id } },
    });
    return { ...created, effectiveState: computeEffectivePostState(created) };
  }

  async softDelete(id: string, principal: Principal) {
    const existing = await this.db.post.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Không tìm thấy bài viết');
    await this.db.post.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'HIDDEN', published: false, updatedById: principal.id },
    });
    await this.db.activityLog.create({
      data: { userId: principal.id, action: 'post.delete', entity: 'post', entityId: id, detail: { title: existing.title } },
    });
    await this.cache.invalidateCatalog();
    return { ok: true };
  }

  async restore(id: string, principal: Principal) {
    const existing = await this.db.post.findFirst({ where: { id, deletedAt: { not: null } } });
    if (!existing) throw new NotFoundException('Không tìm thấy bài viết đã xóa');
    const restored = await this.db.post.update({
      where: { id },
      data: { deletedAt: null, status: 'DRAFT', published: false, updatedById: principal.id },
      include: { category: { select: { id: true, slug: true, name: true } } },
    });
    await this.db.activityLog.create({
      data: { userId: principal.id, action: 'post.restore', entity: 'post', entityId: id },
    });
    await this.cache.invalidateCatalog();
    return { ...restored, effectiveState: computeEffectivePostState(restored) };
  }
}

@Controller('posts')
export class PostsController {
  constructor(private service: PostsService) {}

  @Get()
  list(@Query() query: PublicPostQueryDto) {
    return this.service.publicList(query);
  }

  @Get('categories')
  categories() {
    return this.service.publicCategories();
  }

  @Get('media/:file')
  async media(@Param('file') file: string, @Res() res: Response) {
    if (!/^[a-zA-Z0-9._-]+\.(webp|png|jpe?g)$/i.test(file)) {
      throw new NotFoundException('Tệp hình ảnh không hợp lệ');
    }
    const dir = resolve(process.cwd(), 'uploads', 'posts');
    const target = resolve(dir, file);
    if (!target.startsWith(dir) || !existsSync(target)) {
      throw new NotFoundException('Không tìm thấy hình ảnh bài viết');
    }
    const buf = await readFile(target);
    const ext = file.split('.').pop()?.toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/webp';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(buf);
  }

  @Get(':slug')
  detail(@Param('slug') slug: string) {
    return this.service.publicDetail(slug);
  }

  @Post(':slug/view')
  @UseGuards(RateLimitGuard)
  @RateLimit(30, 60_000)
  recordView(@Param('slug') slug: string) {
    return this.service.recordPublicView(slug);
  }
}

@Controller('admin/posts')
@UseGuards(AccessGuard, PermissionGuard)
export class AdminPostsController {
  constructor(private service: PostsService) {}

  @Get()
  @RequirePermissions('posts.read')
  list(@Query() query: AdminPostQueryDto) {
    return this.service.adminList(query);
  }

  @Get('categories')
  @RequirePermissions('posts.read')
  categories() {
    return this.service.adminCategories();
  }

  @Post('categories')
  @RequirePermissions('posts.create')
  createCategory(@Body() body: PostCategoryDto, @CurrentPrincipal() principal: Principal) {
    return this.service.saveCategory(undefined, body, principal);
  }

  @Patch('categories/:id')
  @RequirePermissions('posts.update')
  updateCategory(@Param('id') id: string, @Body() body: PostCategoryDto, @CurrentPrincipal() principal: Principal) {
    return this.service.saveCategory(id, body, principal);
  }

  @Delete('categories/:id')
  @RequirePermissions('posts.delete')
  deleteCategory(@Param('id') id: string, @CurrentPrincipal() principal: Principal) {
    return this.service.deleteCategory(id, principal);
  }

  @Get('media')
  @RequirePermissions('posts.read')
  media() {
    return this.service.media();
  }

  @Post('upload')
  @RequirePermissions('posts.create')
  @UseInterceptors(FileInterceptor('file'))
  upload(@UploadedFile() file: { originalname: string; buffer: Buffer; size: number } | undefined, @CurrentPrincipal() principal: Principal) {
    return this.service.uploadMedia(file, principal);
  }

  @Post('reorder')
  @RequirePermissions('posts.update')
  reorder(@Body() body: ReorderPostsDto, @CurrentPrincipal() principal: Principal) {
    return this.service.reorderPosts(body.items, principal);
  }

  @Post()
  @RequirePermissions('posts.create')
  create(@Body() body: SavePostDto, @CurrentPrincipal() principal: Principal) {
    return this.service.savePost(undefined, body, principal);
  }

  @Post(':id/duplicate')
  @RequirePermissions('posts.create')
  duplicate(@Param('id') id: string, @CurrentPrincipal() principal: Principal) {
    return this.service.duplicate(id, principal);
  }

  @Patch(':id/status')
  @RequirePermissions('posts.publish')
  quickStatus(@Param('id') id: string, @Body() body: QuickPostStatusDto, @CurrentPrincipal() principal: Principal) {
    return this.service.quickStatus(id, body, principal);
  }

  @Patch(':id/featured')
  @RequirePermissions('posts.update')
  toggleFeatured(@Param('id') id: string, @CurrentPrincipal() principal: Principal) {
    return this.service.toggleFeatured(id, principal);
  }

  @Patch(':id/restore')
  @RequirePermissions('posts.update')
  restore(@Param('id') id: string, @CurrentPrincipal() principal: Principal) {
    return this.service.restore(id, principal);
  }

  @Patch(':id')
  @RequirePermissions('posts.update')
  update(@Param('id') id: string, @Body() body: SavePostDto, @CurrentPrincipal() principal: Principal) {
    return this.service.savePost(id, body, principal);
  }

  @Delete(':id')
  @RequirePermissions('posts.delete')
  remove(@Param('id') id: string, @CurrentPrincipal() principal: Principal) {
    return this.service.softDelete(id, principal);
  }
}
