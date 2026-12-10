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
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
} from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Request, Response } from 'express';
import { PrismaService } from './prisma';
import { RedisService } from './redis';
import { AccessGuard, CurrentPrincipal, PermissionGuard, Principal, RequirePermissions } from './auth';
import { RateLimit, RateLimitGuard } from './rate-limit';
import { optimizeAndSaveImageBuffer } from './banner-upload';

export type ListingStatusValue = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'HIDDEN';

export type EffectiveListingState = {
  displayStatus:
    | 'LIVE'
    | 'SCHEDULED'
    | 'EXPIRED'
    | 'DRAFT'
    | 'HIDDEN'
    | 'SOLD'
    | 'RESERVED'
    | 'TRANSACTING'
    | 'CONSULTING'
    | 'UNAVAILABLE';
  statusLabel: string;
  publicVisible: boolean;
  detailVisible: boolean;
  canCart: boolean;
};

export function slugifyListing(text: string, fallback = 'tin-bien-so'): string {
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
  return cleaned.length >= 3 ? cleaned : fallback;
}

export function generateListingSeo(plate: {
  number: string;
  province: string;
  vehicleType: string;
  digitKnots?: number;
  categories?: { category: { name: string } }[];
}, customTitle?: string) {
  const vehicleLabel = plate.vehicleType === 'CAR' ? 'ô tô' : 'xe máy';
  const catNames = plate.categories?.map((c) => c.category.name).join(', ') || 'Tuyển chọn';
  const title = customTitle?.trim() || `Bán biển số ${vehicleLabel} ${plate.number} – ${plate.province}`;
  const summary = `Biển số ${plate.number} (${vehicleLabel}, khu vực ${plate.province}, ${plate.digitKnots ?? 0} nút · ${catNames}). Tư vấn pháp lý minh bạch.`;
  return {
    title,
    summary,
    seoTitle: `${title} | Kho Biển Số Đẹp`,
    seoDescription: `${summary} Xem giá niêm yết mới nhất, kiểm tra phong thủy và đặt lịch tư vấn trực tiếp.`,
    seoKeywords: `biển số ${plate.number}, biển đẹp ${plate.province}, biển số ${vehicleLabel}, ${catNames}`,
  };
}

export function computeEffectiveListingState(
  listing: {
    status: string;
    publishedAt?: Date | string | null;
    expiresAt?: Date | string | null;
    deletedAt?: Date | string | null;
  },
  plate: {
    status: string;
    deletedAt?: Date | string | null;
  },
  now = new Date(),
): EffectiveListingState {
  if (listing.deletedAt || plate.deletedAt || plate.status === 'HIDDEN') {
    return {
      displayStatus: 'UNAVAILABLE',
      statusLabel: plate.deletedAt || plate.status === 'HIDDEN' ? 'Kho đã ẩn / gỡ' : 'Tin đã xóa',
      publicVisible: false,
      detailVisible: false,
      canCart: false,
    };
  }
  if (listing.status === 'DRAFT') {
    return {
      displayStatus: 'DRAFT',
      statusLabel: 'Bản nháp',
      publicVisible: false,
      detailVisible: false,
      canCart: false,
    };
  }
  if (listing.status === 'HIDDEN') {
    return {
      displayStatus: 'HIDDEN',
      statusLabel: 'Tin đang ẩn',
      publicVisible: false,
      detailVisible: false,
      canCart: false,
    };
  }

  const pubDate = listing.publishedAt ? new Date(listing.publishedAt) : null;
  const expDate = listing.expiresAt ? new Date(listing.expiresAt) : null;

  if (pubDate && pubDate > now) {
    return {
      displayStatus: 'SCHEDULED',
      statusLabel: 'Chờ lịch đăng',
      publicVisible: false,
      detailVisible: false,
      canCart: false,
    };
  }
  if (expDate && expDate <= now) {
    return {
      displayStatus: 'EXPIRED',
      statusLabel: 'Hết hạn hiển thị',
      publicVisible: false,
      detailVisible: false,
      canCart: false,
    };
  }
  if (plate.status === 'SOLD') {
    return {
      displayStatus: 'SOLD',
      statusLabel: 'Biển đã giao dịch',
      publicVisible: false,
      detailVisible: true,
      canCart: false,
    };
  }
  if (plate.status === 'RESERVED') {
    return {
      displayStatus: 'RESERVED',
      statusLabel: 'Biển đang giữ chỗ',
      publicVisible: false,
      detailVisible: true,
      canCart: false,
    };
  }
  if (plate.status === 'TRANSACTING') {
    return {
      displayStatus: 'TRANSACTING',
      statusLabel: 'Biển đang giao dịch',
      publicVisible: false,
      detailVisible: true,
      canCart: false,
    };
  }
  if (plate.status === 'CONSULTING') {
    return {
      displayStatus: 'CONSULTING',
      statusLabel: 'Đang tư vấn hồ sơ',
      publicVisible: false,
      detailVisible: true,
      canCart: false,
    };
  }
  if (plate.status !== 'AVAILABLE') {
    return {
      displayStatus: 'UNAVAILABLE',
      statusLabel: 'Không khả dụng',
      publicVisible: false,
      detailVisible: false,
      canCart: false,
    };
  }
  return {
    displayStatus: 'LIVE',
    statusLabel: 'Đang hiển thị công khai',
    publicVisible: true,
    detailVisible: true,
    canCart: true,
  };
}

type SyncTxClient = {
  licensePlate?: {
    findUnique?: (args: unknown) => Promise<{
      id: string;
      status: string;
      deletedAt: Date | null;
      published: boolean;
      featured: boolean;
    } | null>;
    update?: (args: unknown) => Promise<unknown>;
  };
  plateListing?: {
    findMany?: (args: unknown) => Promise<
      {
        id: string;
        status: string;
        featured: boolean;
        publishedAt: Date | null;
        expiresAt: Date | null;
        deletedAt: Date | null;
      }[]
    >;
  };
  plateListingHistory?: {
    create?: (args: unknown) => Promise<unknown>;
  };
};

export async function syncPlatePublicationFromListings(tx: object, plateId: string) {
  const client = tx as SyncTxClient;
  if (!client?.plateListing?.findMany || !client?.licensePlate?.findUnique || !client?.licensePlate?.update) return;
  const plate = await client.licensePlate.findUnique({
    where: { id: plateId },
    select: { id: true, status: true, deletedAt: true, published: true, featured: true },
  });
  if (!plate) return;

  const listings = await client.plateListing.findMany({
    where: { plateId, deletedAt: null, status: { in: ['PUBLISHED', 'SCHEDULED'] } },
    select: { id: true, status: true, featured: true, publishedAt: true, expiresAt: true, deletedAt: true },
  });

  const now = new Date();
  const liveListings = listings.filter(
    (l) => computeEffectiveListingState(l, { status: 'AVAILABLE', deletedAt: null }, now).displayStatus === 'LIVE',
  );
  const desiredPublished = plate.status === 'AVAILABLE' && plate.deletedAt === null && liveListings.length > 0;
  const desiredFeatured = liveListings.length > 0 ? liveListings.some((l) => l.featured) : plate.featured;

  if (plate.published !== desiredPublished || plate.featured !== desiredFeatured) {
    await client.licensePlate.update({
      where: { id: plateId },
      data: { published: desiredPublished, featured: desiredFeatured },
    });
  }
}

export async function syncListingsAfterInventoryChange(
  tx: object,
  plateId: string,
  note: string,
  actorId?: string,
  snapshotExtra?: Record<string, unknown>,
) {
  const client = tx as SyncTxClient;
  if (!client?.plateListing?.findMany) return;
  const attached = await client.plateListing.findMany({
    where: { plateId, deletedAt: null },
    select: { id: true, status: true, featured: true, publishedAt: true, expiresAt: true, deletedAt: true },
  });
  // Plates without a listing are published directly through the inventory controls.
  if (attached.length === 0) return;
  if (client.plateListingHistory?.create) {
    await Promise.all(
      attached.map((l) =>
        client.plateListingHistory!.create!({
          data: {
            listingId: l.id,
            action: 'INVENTORY_SYNC',
            fromStatus: l.status,
            toStatus: l.status,
            note,
            snapshotJson: snapshotExtra ?? {},
            changedById: actorId ?? null,
          },
        }),
      ),
    );
  }
  await syncPlatePublicationFromListings(tx, plateId);
}

class PublicListingQuery {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsString() province?: string;
  @IsOptional() @IsIn(['CAR', 'MOTORBIKE']) vehicleType?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsBooleanString() featured?: string;
  @IsOptional() @IsBooleanString() includeSold?: string;
  @IsOptional() @Matches(/^\d{1,15}$/) minPrice?: string;
  @IsOptional() @Matches(/^\d{1,15}$/) maxPrice?: string;
  @IsOptional() @IsIn(['newest', 'featured', 'price_asc', 'price_desc', 'views']) sort = 'featured';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(48) limit = 12;
}

class AdminListingQuery {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsIn(['ALL', 'DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN']) status = 'ALL';
  @IsOptional() @IsString() plateStatus?: string;
  @IsOptional() @IsBooleanString() featured?: string;
  @IsOptional() @IsIn(['active', 'deleted', 'all']) deleted = 'active';
  @IsOptional() @IsIn(['updated_desc', 'published_desc', 'price_asc', 'price_desc', 'views_desc']) sort = 'updated_desc';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 25;
}

export class SaveListingDto {
  @IsString() plateId!: string;
  @IsString() @Length(3, 220) title!: string;
  @IsOptional() @IsString() @Length(3, 180) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) slug?: string;
  @IsOptional() @IsString() @Length(0, 500) summary?: string;
  @IsOptional() @IsString() @Length(0, 40000) description?: string;
  @IsOptional() @IsString() @Length(0, 500) @Matches(/^$|^(\/|https:\/\/)/) coverImageUrl?: string;
  @IsOptional() @IsIn(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN']) status?: ListingStatusValue;
  @IsOptional() @IsBoolean() featured?: boolean;
  @IsOptional() @IsString() @Length(0, 120) contactName?: string;
  @IsOptional() @IsString() @Length(0, 32) contactPhone?: string;
  @IsOptional() @IsString() @Length(0, 32) contactZalo?: string;
  @IsOptional() @IsString() @Length(0, 300) contactAddress?: string;
  @IsOptional() @IsString() @Length(0, 220) seoTitle?: string;
  @IsOptional() @IsString() @Length(0, 400) seoDescription?: string;
  @IsOptional() @IsString() @Length(0, 300) seoKeywords?: string;
  @IsOptional() @IsISO8601() publishedAt?: string;
  @IsOptional() @IsISO8601() expiresAt?: string;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}

class QuickStatusDto {
  @IsIn(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'HIDDEN']) status!: ListingStatusValue;
  @IsOptional() @IsISO8601() publishedAt?: string;
  @IsOptional() @IsISO8601() expiresAt?: string;
  @IsOptional() @IsBoolean() featured?: boolean;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}

class BulkListingDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsString({ each: true }) ids!: string[];
  @IsIn(['PUBLISH', 'HIDE', 'DRAFT', 'FEATURE', 'UNFEATURE', 'DELETE', 'RESTORE'])
  action!: 'PUBLISH' | 'HIDE' | 'DRAFT' | 'FEATURE' | 'UNFEATURE' | 'DELETE' | 'RESTORE';
}

const PLATE_WITH_CATS = {
  include: {
    categories: { include: { category: { select: { id: true, slug: true, name: true } } } },
  },
} as const;

@Injectable()
export class ListingsService {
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
    if (!keys.has('listings.publish')) {
      throw new ForbiddenException('Tài khoản chỉ được lưu nháp; cần quyền listings.publish để xuất bản hoặc lên lịch tin đăng');
    }
  }

  private async ensureUniqueSlug(desired: string, excludeId?: string) {
    const base = slugifyListing(desired);
    const hit = await this.db.plateListing.findUnique({ where: { slug: base }, select: { id: true } });
    if (!hit || hit.id === excludeId) return base;
    return `${base.slice(0, 170)}-${randomBytes(3).toString('hex')}`;
  }

  async publicList(query: PublicListingQuery) {
    if (query.minPrice && query.maxPrice && BigInt(query.minPrice) > BigInt(query.maxPrice)) {
      throw new BadRequestException('Giá tối thiểu không được lớn hơn giá tối đa');
    }
    const now = new Date();
    const cleanQ = query.q?.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
    const plateWhere: Record<string, unknown> = {
      deletedAt: null,
      status: query.includeSold === 'true' ? { in: ['AVAILABLE', 'SOLD'] } : 'AVAILABLE',
      ...(query.province
        ? { OR: [{ provinceCode: { contains: query.province.toUpperCase() } }, { province: { contains: query.province } }] }
        : {}),
      ...(query.vehicleType ? { vehicleType: query.vehicleType } : {}),
      ...(query.category ? { categories: { some: { category: { slug: query.category } } } } : {}),
      ...(query.minPrice || query.maxPrice
        ? { price: { ...(query.minPrice ? { gte: query.minPrice } : {}), ...(query.maxPrice ? { lte: query.maxPrice } : {}) } }
        : {}),
    };

    const where = {
      deletedAt: null,
      status: { in: ['PUBLISHED', 'SCHEDULED'] as ('PUBLISHED' | 'SCHEDULED')[] },
      AND: [
        { OR: [{ publishedAt: null }, { publishedAt: { lte: now } }] },
        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      ],
      ...(query.featured !== undefined ? { featured: query.featured === 'true' } : {}),
      plate: plateWhere,
      ...(query.q
        ? {
            OR: [
              { title: { contains: query.q } },
              { summary: { contains: query.q } },
              ...(cleanQ ? [{ plate: { normalizedNumber: { contains: cleanQ } } }] : []),
            ],
          }
        : {}),
    };

    const orderBy =
      query.sort === 'price_asc'
        ? [{ plate: { price: 'asc' as const } }, { id: 'asc' as const }]
        : query.sort === 'price_desc'
          ? [{ plate: { price: 'desc' as const } }, { id: 'asc' as const }]
          : query.sort === 'views'
            ? [{ views: 'desc' as const }, { id: 'asc' as const }]
            : query.sort === 'newest'
              ? [{ publishedAt: 'desc' as const }, { updatedAt: 'desc' as const }, { id: 'asc' as const }]
              : [{ featured: 'desc' as const }, { publishedAt: 'desc' as const }, { id: 'asc' as const }];

    const [rows, total] = await this.db.$transaction([
      this.db.plateListing.findMany({
        where,
        include: { plate: PLATE_WITH_CATS },
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.db.plateListing.count({ where }),
    ]);

    const items = rows.map((row) => ({
      ...row,
      effectiveState: computeEffectiveListingState(row, row.plate, now),
    }));

    return { items, total, page: query.page, pages: Math.ceil(total / query.limit) };
  }

  async publicDetail(slug: string) {
    const now = new Date();
    const listing = await this.db.plateListing.findFirst({
      where: {
        deletedAt: null,
        OR: [{ slug }, { AND: [{ plate: { slug } }, { status: { in: ['PUBLISHED', 'SCHEDULED'] } }] }],
      },
      include: { plate: PLATE_WITH_CATS },
      orderBy: [{ publishedAt: 'desc' }, { updatedAt: 'desc' }],
    });
    if (!listing) throw new NotFoundException('Không tìm thấy tin đăng biển số');

    const effective = computeEffectiveListingState(listing, listing.plate, now);
    if (!effective.detailVisible) {
      throw new NotFoundException('Tin đăng hiện chưa công khai hoặc đã hết hạn');
    }

    const related = await this.db.plateListing.findMany({
      where: {
        id: { not: listing.id },
        deletedAt: null,
        status: { in: ['PUBLISHED', 'SCHEDULED'] },
        AND: [
          { OR: [{ publishedAt: null }, { publishedAt: { lte: now } }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        ],
        plate: {
          deletedAt: null,
          status: 'AVAILABLE',
          OR: [{ provinceCode: listing.plate.provinceCode }, { vehicleType: listing.plate.vehicleType }],
        },
      },
      include: { plate: PLATE_WITH_CATS },
      orderBy: [{ featured: 'desc' }, { publishedAt: 'desc' }],
      take: 4,
    });

    return {
      ...listing,
      effectiveState: effective,
      related: related.map((r) => ({
        ...r,
        effectiveState: computeEffectiveListingState(r, r.plate, now),
      })),
    };
  }

  async recordPublicView(slug: string, visitorSeed: string) {
    const listing = await this.db.plateListing.findFirst({
      where: { deletedAt: null, OR: [{ slug }, { plate: { slug } }] },
      include: { plate: { select: { id: true, status: true, deletedAt: true } } },
    });
    if (!listing) throw new NotFoundException('Không tìm thấy tin đăng');
    const state = computeEffectiveListingState(listing, listing.plate);
    if (!state.detailVisible) throw new NotFoundException('Không tìm thấy tin đăng');

    const visitorHash = createHash('sha256').update(visitorSeed).digest('hex');
    await this.db.$transaction([
      this.db.plateListing.update({ where: { id: listing.id }, data: { views: { increment: 1 } } }),
      this.db.plateView.create({ data: { plateId: listing.plateId, visitorHash } }),
      this.db.licensePlate.update({ where: { id: listing.plateId }, data: { views: { increment: 1 } } }),
    ]);
    return { ok: true };
  }

  async adminList(query: AdminListingQuery) {
    const now = new Date();
    const deletedFilter =
      query.deleted === 'deleted' ? { deletedAt: { not: null } } : query.deleted === 'all' ? {} : { deletedAt: null };
    const cleanQ = query.q?.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
    const where: Record<string, unknown> = {
      ...deletedFilter,
      ...(query.status && query.status !== 'ALL' ? { status: query.status } : {}),
      ...(query.featured !== undefined ? { featured: query.featured === 'true' } : {}),
      ...(query.plateStatus ? { plate: { status: query.plateStatus } } : {}),
      ...(query.q
        ? {
            OR: [
              { title: { contains: query.q } },
              { slug: { contains: query.q } },
              { contactPhone: { contains: query.q } },
              { plate: { number: { contains: query.q } } },
              { plate: { sku: { contains: query.q } } },
              ...(cleanQ ? [{ plate: { normalizedNumber: { contains: cleanQ } } }] : []),
            ],
          }
        : {}),
    };

    const orderBy =
      query.sort === 'published_desc'
        ? [{ publishedAt: 'desc' as const }, { updatedAt: 'desc' as const }]
        : query.sort === 'views_desc'
          ? [{ views: 'desc' as const }, { updatedAt: 'desc' as const }]
          : query.sort === 'price_asc'
            ? [{ plate: { price: 'asc' as const } }]
            : query.sort === 'price_desc'
              ? [{ plate: { price: 'desc' as const } }]
              : [{ updatedAt: 'desc' as const }];

    const [items, total, draftCount, scheduledCount, publishedCount, hiddenCount, featuredCount] =
      await this.db.$transaction([
        this.db.plateListing.findMany({
          where,
          include: {
            plate: PLATE_WITH_CATS,
            createdBy: { select: { id: true, email: true, fullName: true } },
            updatedBy: { select: { id: true, email: true, fullName: true } },
          },
          orderBy,
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
        this.db.plateListing.count({ where }),
        this.db.plateListing.count({ where: { deletedAt: null, status: 'DRAFT' } }),
        this.db.plateListing.count({ where: { deletedAt: null, status: 'SCHEDULED' } }),
        this.db.plateListing.count({ where: { deletedAt: null, status: 'PUBLISHED' } }),
        this.db.plateListing.count({ where: { deletedAt: null, status: 'HIDDEN' } }),
        this.db.plateListing.count({ where: { deletedAt: null, featured: true } }),
      ]);

    return {
      items: items.map((item) => ({
        ...item,
        effectiveState: computeEffectiveListingState(item, item.plate, now),
      })),
      counts: {
        draft: draftCount,
        scheduled: scheduledCount,
        published: publishedCount,
        hidden: hiddenCount,
        featured: featuredCount,
      },
      total,
      page: query.page,
      pages: Math.ceil(total / query.limit),
    };
  }

  async history(id: string) {
    const exists = await this.db.plateListing.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new NotFoundException('Không tìm thấy tin đăng');
    return this.db.plateListingHistory.findMany({
      where: { listingId: id },
      include: { changedBy: { select: { email: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
  }

  async save(id: string | undefined, input: SaveListingDto, principal: Principal) {
    const targetStatus: ListingStatusValue = input.status ?? 'DRAFT';
    if (targetStatus === 'PUBLISHED' || targetStatus === 'SCHEDULED') {
      await this.ensurePublishPermission(principal);
    }

    const plate = await this.db.licensePlate.findFirst({
      where: { id: input.plateId, deletedAt: null },
      include: { categories: { include: { category: { select: { name: true } } } } },
    });
    if (!plate) {
      throw new NotFoundException('Không tìm thấy biển số hợp lệ trong kho (hoặc đã bị xóa mềm)');
    }

    if (targetStatus === 'PUBLISHED' || targetStatus === 'SCHEDULED') {
      if (plate.status !== 'AVAILABLE') {
        throw new ConflictException(`Biển số đang ở trạng thái ${plate.status}; chỉ biển AVAILABLE mới được đăng/lên lịch`);
      }
      const conflictLive = await this.db.plateListing.findFirst({
        where: {
          plateId: plate.id,
          deletedAt: null,
          status: { in: ['PUBLISHED', 'SCHEDULED'] },
          ...(id ? { id: { not: id } } : {}),
        },
        select: { id: true, title: true },
      });
      if (conflictLive) {
        throw new ConflictException(`Biển số ${plate.number} đã có tin "${conflictLive.title}" đang đăng hoặc chờ lịch`);
      }
    }

    let publishedAt: Date | null = input.publishedAt ? new Date(input.publishedAt) : null;
    const expiresAt: Date | null = input.expiresAt ? new Date(input.expiresAt) : null;
    if (targetStatus === 'SCHEDULED' && !publishedAt) {
      throw new BadRequestException('Vui lòng chọn thời gian bắt đầu khi lên lịch đăng tin');
    }
    if (targetStatus === 'PUBLISHED' && !publishedAt) {
      publishedAt = new Date();
    }
    if (publishedAt && expiresAt && publishedAt >= expiresAt) {
      throw new BadRequestException('Thời gian kết thúc hiển thị phải sau thời gian bắt đầu đăng');
    }

    const seoDefaults = generateListingSeo(plate, input.title);
    const slug = await this.ensureUniqueSlug(input.slug?.trim() || `${input.title} ${plate.number}`, id);

    const old = id ? await this.db.plateListing.findFirst({ where: { id, deletedAt: null } }) : null;
    if (id && !old) throw new NotFoundException('Không tìm thấy tin đăng');

    const saved = await this.db.$transaction(async (tx) => {
      const data = {
        plateId: plate.id,
        slug,
        title: input.title.trim(),
        summary: input.summary?.trim() || seoDefaults.summary,
        description: input.description?.trim() || plate.description || seoDefaults.summary,
        coverImageUrl: input.coverImageUrl?.trim() || null,
        status: targetStatus,
        featured: input.featured ?? false,
        contactName: input.contactName?.trim() || null,
        contactPhone: input.contactPhone?.trim() || null,
        contactZalo: input.contactZalo?.trim() || null,
        contactAddress: input.contactAddress?.trim() || null,
        seoTitle: input.seoTitle?.trim() || seoDefaults.seoTitle,
        seoDescription: input.seoDescription?.trim() || seoDefaults.seoDescription,
        seoKeywords: input.seoKeywords?.trim() || seoDefaults.seoKeywords,
        publishedAt,
        expiresAt,
        updatedById: principal.id,
      };

      const record = old
        ? await tx.plateListing.update({ where: { id }, data, include: { plate: PLATE_WITH_CATS } })
        : await tx.plateListing.create({
            data: { ...data, createdById: principal.id },
            include: { plate: PLATE_WITH_CATS },
          });

      const actionName =
        !old
          ? targetStatus === 'PUBLISHED'
            ? 'PUBLISH'
            : targetStatus === 'SCHEDULED'
              ? 'SCHEDULE'
              : 'CREATE'
          : old.status !== targetStatus
            ? targetStatus === 'PUBLISHED'
              ? 'PUBLISH'
              : targetStatus === 'SCHEDULED'
                ? 'SCHEDULE'
                : targetStatus === 'HIDDEN'
                  ? 'HIDE'
                  : 'UPDATE'
            : 'UPDATE';

      await tx.plateListingHistory.create({
        data: {
          listingId: record.id,
          action: actionName,
          fromStatus: old?.status ?? null,
          toStatus: record.status,
          note: input.note?.trim() || `${old ? 'Cập nhật' : 'Tạo'} tin đăng (${record.status})`,
          snapshotJson: {
            title: record.title,
            slug: record.slug,
            featured: record.featured,
            plateNumber: plate.number,
            platePrice: String(plate.price),
          },
          changedById: principal.id,
        },
      });

      if (old && old.plateId !== plate.id) {
        await syncPlatePublicationFromListings(tx, old.plateId);
      }
      await syncPlatePublicationFromListings(tx, plate.id);

      await tx.activityLog.create({
        data: {
          userId: principal.id,
          action: old ? 'listing.update' : 'listing.create',
          entity: 'plate_listing',
          entityId: record.id,
          detail: { title: record.title, plateNumber: plate.number, status: record.status },
        },
      });

      return record;
    });

    await this.cache.invalidateCatalog();
    return { ...saved, effectiveState: computeEffectiveListingState(saved, saved.plate) };
  }

  async duplicate(id: string, principal: Principal) {
    const src = await this.db.plateListing.findFirst({ where: { id, deletedAt: null }, include: { plate: true } });
    if (!src) throw new NotFoundException('Không tìm thấy tin đăng để sao chép');
    const copySlug = await this.ensureUniqueSlug(`${src.slug}-ban-sao`);

    const duplicated = await this.db.$transaction(async (tx) => {
      const copy = await tx.plateListing.create({
        data: {
          plateId: src.plateId,
          slug: copySlug,
          title: `[Bản sao] ${src.title}`.slice(0, 220),
          summary: src.summary,
          description: src.description,
          coverImageUrl: src.coverImageUrl,
          status: 'DRAFT',
          featured: false,
          contactName: src.contactName,
          contactPhone: src.contactPhone,
          contactZalo: src.contactZalo,
          contactAddress: src.contactAddress,
          seoTitle: src.seoTitle,
          seoDescription: src.seoDescription,
          seoKeywords: src.seoKeywords,
          createdById: principal.id,
          updatedById: principal.id,
        },
        include: { plate: PLATE_WITH_CATS },
      });
      await tx.plateListingHistory.create({
        data: {
          listingId: copy.id,
          action: 'DUPLICATE',
          toStatus: 'DRAFT',
          note: `Sao chép từ tin "${src.title}"`,
          changedById: principal.id,
        },
      });
      await tx.activityLog.create({
        data: {
          userId: principal.id,
          action: 'listing.duplicate',
          entity: 'plate_listing',
          entityId: copy.id,
          detail: { sourceId: id },
        },
      });
      return copy;
    });

    return { ...duplicated, effectiveState: computeEffectiveListingState(duplicated, duplicated.plate) };
  }

  async quickStatus(id: string, input: QuickStatusDto, principal: Principal) {
    if (input.status === 'PUBLISHED' || input.status === 'SCHEDULED') {
      await this.ensurePublishPermission(principal);
    }
    const existing = await this.db.plateListing.findFirst({ where: { id, deletedAt: null }, include: { plate: true } });
    if (!existing) throw new NotFoundException('Không tìm thấy tin đăng');

    if (input.status === 'PUBLISHED' || input.status === 'SCHEDULED') {
      if (existing.plate.deletedAt || existing.plate.status !== 'AVAILABLE') {
        throw new ConflictException(`Biển số đang ở trạng thái ${existing.plate.status}, không thể đăng công khai`);
      }
      const conflict = await this.db.plateListing.findFirst({
        where: { plateId: existing.plateId, deletedAt: null, id: { not: id }, status: { in: ['PUBLISHED', 'SCHEDULED'] } },
        select: { title: true },
      });
      if (conflict) throw new ConflictException(`Biển số này đã có tin "${conflict.title}" đang đăng hoặc chờ lịch`);
    }

    const publishedAt =
      input.publishedAt !== undefined
        ? new Date(input.publishedAt)
        : input.status === 'PUBLISHED' && !existing.publishedAt
          ? new Date()
          : existing.publishedAt;
    const expiresAt = input.expiresAt !== undefined ? new Date(input.expiresAt) : existing.expiresAt;
    if (input.status === 'SCHEDULED' && !publishedAt) {
      throw new BadRequestException('Cần chọn thời gian đăng khi chuyển sang Chờ lịch');
    }
    if (publishedAt && expiresAt && publishedAt >= expiresAt) {
      throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu');
    }

    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.plateListing.update({
        where: { id },
        data: {
          status: input.status,
          publishedAt,
          expiresAt,
          ...(input.featured !== undefined ? { featured: input.featured } : {}),
          updatedById: principal.id,
        },
        include: { plate: PLATE_WITH_CATS },
      });
      await tx.plateListingHistory.create({
        data: {
          listingId: id,
          action: input.status === 'PUBLISHED' ? 'PUBLISH' : input.status === 'HIDDEN' ? 'HIDE' : 'UPDATE',
          fromStatus: existing.status,
          toStatus: input.status,
          note: input.note?.trim() || `Chuyển trạng thái sang ${input.status}`,
          changedById: principal.id,
        },
      });
      await syncPlatePublicationFromListings(tx, existing.plateId);
      await tx.activityLog.create({
        data: { userId: principal.id, action: 'listing.status', entity: 'plate_listing', entityId: id, detail: { status: input.status } },
      });
      return row;
    });

    await this.cache.invalidateCatalog();
    return { ...updated, effectiveState: computeEffectiveListingState(updated, updated.plate) };
  }

  async bulkAction(input: BulkListingDto, principal: Principal) {
    if (input.action === 'PUBLISH') {
      await this.ensurePublishPermission(principal);
    }
    const items = await this.db.plateListing.findMany({
      where: { id: { in: input.ids } },
      include: { plate: { select: { id: true, status: true, deletedAt: true } } },
    });
    if (!items.length) throw new BadRequestException('Chưa chọn tin đăng hợp lệ');

    const affectedPlateIds = new Set<string>();
    const updated = await this.db.$transaction(async (tx) => {
      let count = 0;
      const seenPublishedPlates = new Set<string>();
      for (const item of items) {
        if (input.action === 'PUBLISH') {
          if (item.deletedAt || item.plate.deletedAt || item.plate.status !== 'AVAILABLE') continue;
          if (seenPublishedPlates.has(item.plateId)) continue;
          const otherLive = await tx.plateListing.findFirst({
            where: { plateId: item.plateId, deletedAt: null, id: { not: item.id }, status: { in: ['PUBLISHED', 'SCHEDULED'] } },
            select: { id: true },
          });
          if (otherLive) continue;
          seenPublishedPlates.add(item.plateId);
        }

        const data: Record<string, unknown> = { updatedById: principal.id };
        if (input.action === 'PUBLISH') {
          data.status = 'PUBLISHED';
          if (!item.publishedAt) data.publishedAt = new Date();
        } else if (input.action === 'HIDE') {
          data.status = 'HIDDEN';
        } else if (input.action === 'DRAFT') {
          data.status = 'DRAFT';
        } else if (input.action === 'FEATURE') {
          data.featured = true;
        } else if (input.action === 'UNFEATURE') {
          data.featured = false;
        } else if (input.action === 'DELETE') {
          data.deletedAt = new Date();
          data.status = 'HIDDEN';
        } else if (input.action === 'RESTORE') {
          data.deletedAt = null;
          data.status = 'DRAFT';
        }

        await tx.plateListing.update({ where: { id: item.id }, data });
        await tx.plateListingHistory.create({
          data: {
            listingId: item.id,
            action: 'BULK_UPDATE',
            fromStatus: item.status,
            toStatus: (data.status as ListingStatusValue | undefined) ?? item.status,
            note: `Thao tác hàng loạt: ${input.action}`,
            changedById: principal.id,
          },
        });
        affectedPlateIds.add(item.plateId);
        count += 1;
      }

      for (const plateId of affectedPlateIds) {
        await syncPlatePublicationFromListings(tx, plateId);
      }

      await tx.activityLog.create({
        data: { userId: principal.id, action: 'listing.bulk', entity: 'plate_listing', detail: { action: input.action, count } },
      });
      return count;
    });

    await this.cache.invalidateCatalog();
    return { updated };
  }

  async softDelete(id: string, principal: Principal) {
    const old = await this.db.plateListing.findFirst({ where: { id, deletedAt: null } });
    if (!old) throw new NotFoundException('Không tìm thấy tin đăng');

    await this.db.$transaction(async (tx) => {
      await tx.plateListing.update({
        where: { id },
        data: { deletedAt: new Date(), status: 'HIDDEN', updatedById: principal.id },
      });
      await tx.plateListingHistory.create({
        data: {
          listingId: id,
          action: 'DELETE',
          fromStatus: old.status,
          toStatus: 'HIDDEN',
          note: 'Xóa mềm tin đăng (giữ nguyên biển số kho & giao dịch)',
          changedById: principal.id,
        },
      });
      await syncPlatePublicationFromListings(tx, old.plateId);
      await tx.activityLog.create({
        data: { userId: principal.id, action: 'listing.delete', entity: 'plate_listing', entityId: id, detail: { title: old.title } },
      });
    });

    await this.cache.invalidateCatalog();
    return { ok: true };
  }

  async restore(id: string, principal: Principal) {
    const old = await this.db.plateListing.findFirst({ where: { id, deletedAt: { not: null } } });
    if (!old) throw new NotFoundException('Không tìm thấy tin đăng trong thùng rác');

    const restored = await this.db.$transaction(async (tx) => {
      const row = await tx.plateListing.update({
        where: { id },
        data: { deletedAt: null, status: 'DRAFT', updatedById: principal.id },
        include: { plate: PLATE_WITH_CATS },
      });
      await tx.plateListingHistory.create({
        data: {
          listingId: id,
          action: 'RESTORE',
          fromStatus: old.status,
          toStatus: 'DRAFT',
          note: 'Khôi phục tin đăng về Bản nháp',
          changedById: principal.id,
        },
      });
      await tx.activityLog.create({
        data: { userId: principal.id, action: 'listing.restore', entity: 'plate_listing', entityId: id },
      });
      return row;
    });

    return { ...restored, effectiveState: computeEffectiveListingState(restored, restored.plate) };
  }

  async uploadCover(file: { originalname: string; buffer: Buffer; size: number } | undefined, principal: Principal) {
    const res = await optimizeAndSaveImageBuffer(file, {
      maxWidth: 1440,
      subDir: 'listings',
      prefix: 'lst',
      publicPrefix: '/api/listings/media/',
    });
    const media = await this.db.media.create({
      data: { fileName: res.fileName, mimeType: res.mimeType, size: res.optimizedSize, url: res.url, createdBy: principal.id },
    });
    await this.db.activityLog.create({
      data: {
        userId: principal.id,
        action: 'listing.upload_cover',
        entity: 'media',
        entityId: media.id,
        detail: { fileName: res.fileName, originalSize: res.originalSize, optimizedSize: res.optimizedSize },
      },
    });
    return { ...res, id: media.id };
  }
}

@Controller('listings')
@UseGuards(RateLimitGuard)
export class PublicListingsController {
  constructor(private readonly service: ListingsService) {}

  @Get()
  list(@Query() query: PublicListingQuery) {
    return this.service.publicList(query);
  }

  @Get('media/:file')
  async media(@Param('file') file: string, @Res() res: Response) {
    if (!/^[a-zA-Z0-9._-]+\.(webp|png|jpe?g)$/.test(file)) {
      throw new NotFoundException('Không tìm thấy tệp ảnh');
    }
    const dir = resolve(process.cwd(), 'uploads', 'listings');
    const full = resolve(dir, file);
    if (!full.startsWith(dir) || !existsSync(full)) {
      throw new NotFoundException('Không tìm thấy tệp ảnh');
    }
    const buf = await readFile(full);
    res.setHeader('Content-Type', file.endsWith('.webp') ? 'image/webp' : file.endsWith('.png') ? 'image/png' : 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(buf);
  }

  @Post(':slug/view')
  @RateLimit(30, 60000)
  recordView(@Param('slug') slug: string, @Req() req: Request) {
    const seed = `${req.ip ?? 'anon'}:${req.headers['user-agent'] ?? ''}`;
    return this.service.recordPublicView(slug, seed);
  }

  @Get(':slug')
  detail(@Param('slug') slug: string) {
    return this.service.publicDetail(slug);
  }
}

@Controller('admin/listings')
@UseGuards(AccessGuard, PermissionGuard)
export class AdminListingsController {
  constructor(private readonly service: ListingsService) {}

  @Get()
  @RequirePermissions('listings.read')
  list(@Query() query: AdminListingQuery) {
    return this.service.adminList(query);
  }

  @Get(':id/history')
  @RequirePermissions('listings.read')
  history(@Param('id') id: string) {
    return this.service.history(id);
  }

  @Post('upload')
  @RequirePermissions('listings.create')
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @UploadedFile() file: { originalname: string; buffer: Buffer; size: number } | undefined,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.service.uploadCover(file, principal);
  }

  @Post('bulk')
  @RequirePermissions('listings.update')
  bulk(@Body() body: BulkListingDto, @CurrentPrincipal() principal: Principal) {
    return this.service.bulkAction(body, principal);
  }

  @Post(':id/duplicate')
  @RequirePermissions('listings.create')
  duplicate(@Param('id') id: string, @CurrentPrincipal() principal: Principal) {
    return this.service.duplicate(id, principal);
  }

  @Post()
  @RequirePermissions('listings.create')
  create(@Body() body: SaveListingDto, @CurrentPrincipal() principal: Principal) {
    return this.service.save(undefined, body, principal);
  }

  @Patch(':id/status')
  @RequirePermissions('listings.publish')
  quickStatus(@Param('id') id: string, @Body() body: QuickStatusDto, @CurrentPrincipal() principal: Principal) {
    return this.service.quickStatus(id, body, principal);
  }

  @Patch(':id/restore')
  @RequirePermissions('listings.update')
  restore(@Param('id') id: string, @CurrentPrincipal() principal: Principal) {
    return this.service.restore(id, principal);
  }

  @Patch(':id')
  @RequirePermissions('listings.update')
  update(@Param('id') id: string, @Body() body: SaveListingDto, @CurrentPrincipal() principal: Principal) {
    return this.service.save(id, body, principal);
  }

  @Delete(':id')
  @RequirePermissions('listings.delete')
  remove(@Param('id') id: string, @CurrentPrincipal() principal: Principal) {
    return this.service.softDelete(id, principal);
  }
}
