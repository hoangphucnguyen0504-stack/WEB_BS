import { BadRequestException, Controller, Get, Header, Injectable, NotFoundException, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, Max, Min, IsBooleanString, Matches, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';
import { createHash } from 'node:crypto';
import { Request, Response } from 'express';
import sharp from 'sharp';
import { PrismaService } from './prisma';
import { RedisService } from './redis';
import { RateLimit, RateLimitGuard } from './rate-limit';

class PlateQuery {
  @IsOptional() @IsString() @MaxLength(32) q?: string;
  @IsOptional() @IsString() province?: string;
  @IsOptional() @IsIn(['CAR', 'MOTORBIKE']) vehicleType?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() @MaxLength(8) series?: string;
  @IsOptional() @IsString() @MaxLength(8) startsWith?: string;
  @IsOptional() @IsString() @MaxLength(8) endsWith?: string;
  @IsOptional() @IsString() @MaxLength(10) includeDigits?: string;
  @IsOptional() @IsString() @MaxLength(10) excludeDigits?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(9) knots?: number;
  @IsOptional() @IsIn(['KIM', 'MOC', 'THUY', 'HOA', 'THO']) element?: string;
  @IsOptional() @IsBooleanString() vip?: string;
  @IsOptional() @IsBooleanString() featured?: string;
  @IsOptional() @IsIn(['AVAILABLE', 'SOLD']) status?: string;
  @IsOptional() @Matches(/^\d{1,15}$/) minPrice?: string;
  @IsOptional() @Matches(/^\d{1,15}$/) maxPrice?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(48) limit = 12;
  @IsOptional() @IsIn(['newest', 'oldest', 'price_asc', 'price_desc', 'views', 'favorites', 'relevance']) sort: string = 'newest';
}

const ELEMENT_LAST_DIGITS: Record<string, string[]> = {
  KIM: ['6', '7'],
  MOC: ['3', '4'],
  THUY: ['0', '1'],
  HOA: ['9'],
  THO: ['2', '5', '8'],
};

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => escapes[c]);

function buildPlateSvg(number: string, province: string, layout: string, vehicleType: string) {
  const num = esc(number);
  const prov = esc(province);
  if (layout === 'SQUARE' || (layout === 'AUTO' && vehicleType === 'MOTORBIKE')) {
    const parts = number.split('-');
    const top = esc(parts[0] ?? number.slice(0, 4));
    const bottom = esc(parts.slice(1).join('-') || number.slice(4));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="640" viewBox="0 0 800 640"><rect width="800" height="640" fill="#f7f5f0"/><rect x="130" y="75" width="540" height="430" rx="28" fill="#ffffff" stroke="#18181b" stroke-width="10"/><rect x="148" y="93" width="504" height="394" rx="20" fill="none" stroke="#d4af37" stroke-width="2"/><text x="400" y="135" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="700" letter-spacing="5" fill="#991b1b">KHO BIỂN SỐ ĐẸP</text><text x="400" y="255" text-anchor="middle" font-family="Arial,sans-serif" font-size="88" font-weight="800" letter-spacing="6" fill="#111827">${top}</text><text x="400" y="385" text-anchor="middle" font-family="Arial,sans-serif" font-size="96" font-weight="800" letter-spacing="6" fill="#111827">${bottom}</text><text x="400" y="455" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" letter-spacing="3" fill="#71717a">${prov}</text><text x="400" y="575" text-anchor="middle" font-family="Arial,sans-serif" font-size="16" letter-spacing="2" fill="#71717a">ẢNH MINH HỌA — KHÔNG PHẢI BIỂN SỐ THẬT</text></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="560" viewBox="0 0 1200 560"><rect width="1200" height="560" fill="#f7f5f0"/><circle cx="600" cy="270" r="220" fill="#e7dec8" opacity=".35"/><rect x="100" y="110" width="1000" height="300" rx="28" fill="#ffffff" stroke="#18181b" stroke-width="10"/><rect x="116" y="126" width="968" height="268" rx="20" fill="none" stroke="#d4af37" stroke-width="2.5"/><text x="600" y="178" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="700" letter-spacing="6" fill="#991b1b">KHO BIỂN SỐ ĐẸP</text><text x="600" y="310" text-anchor="middle" font-family="Arial,sans-serif" font-size="94" font-weight="800" letter-spacing="8" fill="#111827">${num}</text><text x="600" y="365" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" letter-spacing="3" fill="#71717a">${prov}</text><text x="600" y="485" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" letter-spacing="2" fill="#71717a">ẢNH MINH HỌA — KHÔNG PHẢI BIỂN SỐ THẬT</text></svg>`;
}

@Injectable()
export class PlatesService {
  constructor(private db: PrismaService, private cache: RedisService) {}

  async list(query: PlateQuery) {
    const cacheKey = await this.cache.key('plates:list', query);
    const cached = await this.cache.get<{ items: unknown[]; total: number; page: number; pages: number }>(cacheKey);
    if (cached) return cached;

    if (query.minPrice && query.maxPrice && BigInt(query.minPrice) > BigInt(query.maxPrice)) {
      throw new BadRequestException('Giá tối thiểu không được lớn hơn giá tối đa');
    }

    let matchedIds: string[] | undefined;
    const targetStatus = (query.status ?? 'AVAILABLE') as 'AVAILABLE' | 'SOLD';
    if (query.q && /[*?]/.test(query.q)) {
      let pattern = query.q.normalize('NFKC').replace(/[^\p{L}\p{N}*?]/gu, '').toUpperCase().replace(/\*/g, '%').replace(/\?/g, '_');
      if (!query.q.includes('*')) pattern = `%${pattern}%`;
      const hasLetters = /[A-Z]/.test(pattern);
      const rows = targetStatus === 'AVAILABLE'
        ? hasLetters
          ? await this.db.$queryRaw<Array<{ id: string }>>`SELECT id FROM license_plates WHERE normalizedNumber LIKE ${pattern} AND published = true AND status = 'AVAILABLE' AND deletedAt IS NULL`
          : await this.db.$queryRaw<Array<{ id: string }>>`SELECT id FROM license_plates WHERE (normalizedNumber LIKE ${pattern} OR RIGHT(normalizedNumber, 5) LIKE ${pattern} OR RIGHT(normalizedNumber, 4) LIKE ${pattern}) AND published = true AND status = 'AVAILABLE' AND deletedAt IS NULL`
        : hasLetters
          ? await this.db.$queryRaw<Array<{ id: string }>>`SELECT id FROM license_plates WHERE normalizedNumber LIKE ${pattern} AND status = 'SOLD' AND deletedAt IS NULL`
          : await this.db.$queryRaw<Array<{ id: string }>>`SELECT id FROM license_plates WHERE (normalizedNumber LIKE ${pattern} OR RIGHT(normalizedNumber, 5) LIKE ${pattern} OR RIGHT(normalizedNumber, 4) LIKE ${pattern}) AND status = 'SOLD' AND deletedAt IS NULL`;
      matchedIds = rows.map(({ id }) => id);
    }

    const andFilters: Record<string, unknown>[] = [];
    if (query.element && ELEMENT_LAST_DIGITS[query.element]) {
      andFilters.push({ OR: ELEMENT_LAST_DIGITS[query.element].map((d) => ({ normalizedNumber: { endsWith: d } })) });
    }
    if (query.startsWith) {
      const clean = query.startsWith.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      if (clean) andFilters.push({ normalizedNumber: { startsWith: clean } });
    }
    if (query.endsWith) {
      const clean = query.endsWith.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      if (clean) andFilters.push({ normalizedNumber: { endsWith: clean } });
    }
    if (query.includeDigits) {
      for (const ch of new Set(query.includeDigits.replace(/[^0-9]/g, '').split(''))) {
        andFilters.push({ normalizedNumber: { contains: ch } });
      }
    }
    if (query.excludeDigits) {
      for (const ch of new Set(query.excludeDigits.replace(/[^0-9]/g, '').split(''))) {
        andFilters.push({ NOT: { normalizedNumber: { contains: ch } } });
      }
    }

    const where = {
      ...(targetStatus === 'AVAILABLE' ? { published: true } : {}),
      status: targetStatus,
      deletedAt: null,
      ...(query.province ? { OR: [{ provinceCode: { contains: query.province.toUpperCase() } }, { province: { contains: query.province } }] } : {}),
      ...(query.vehicleType ? { vehicleType: query.vehicleType } : {}),
      ...(query.series ? { series: { contains: query.series.toUpperCase() } } : {}),
      ...(query.knots !== undefined ? { digitKnots: query.knots } : {}),
      ...(query.category ? { categories: { some: { category: { slug: query.category } } } } : {}),
      ...(query.vip === undefined ? {} : { vip: query.vip === 'true' }),
      ...(query.featured === undefined ? {} : { featured: query.featured === 'true' }),
      ...(query.minPrice || query.maxPrice ? { price: { ...(query.minPrice ? { gte: query.minPrice } : {}), ...(query.maxPrice ? { lte: query.maxPrice } : {}) } } : {}),
      ...(query.q ? (matchedIds ? { id: { in: matchedIds } } : { normalizedNumber: { contains: query.q.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase() } }) : {}),
      ...(andFilters.length ? { AND: andFilters } : {}),
    };

    const orderBy =
      query.sort === 'price_asc'
        ? { price: 'asc' as const }
        : query.sort === 'price_desc'
          ? { price: 'desc' as const }
          : query.sort === 'oldest'
            ? { createdAt: 'asc' as const }
            : query.sort === 'views'
              ? { views: 'desc' as const }
              : query.sort === 'favorites'
                ? { favorites: { _count: 'desc' as const } }
                : query.sort === 'relevance'
                  ? [{ vip: 'desc' as const }, { featured: 'desc' as const }, { views: 'desc' as const }, { updatedAt: 'desc' as const }]
                  : { updatedAt: 'desc' as const };

    const [items, total] = await this.db.$transaction([
      this.db.licensePlate.findMany({
        where,
        include: {
          categories: { include: { category: true } },
          _count: { select: { favorites: true } },
        },
        orderBy: [...(Array.isArray(orderBy) ? orderBy : [orderBy]), { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.db.licensePlate.count({ where }),
    ]);

    const result = { items, total, page: query.page, pages: Math.ceil(total / query.limit) };
    await this.cache.set(cacheKey, result, 30);
    return result;
  }

  async detail(slug: string) {
    const plate = await this.db.licensePlate.findFirst({
      where: {
        slug,
        deletedAt: null,
        OR: [
          { status: 'AVAILABLE', published: true },
          { status: 'SOLD' },
          {
            status: { in: ['RESERVED', 'TRANSACTING', 'CONSULTING'] },
            listings: { some: { deletedAt: null, status: { in: ['PUBLISHED', 'SCHEDULED'] } } },
          },
        ],
      },
      include: {
        categories: { include: { category: true } },
        _count: { select: { favorites: true } },
      },
    });
    if (!plate) throw new NotFoundException('Không tìm thấy biển số');

    const priceNum = Number(plate.price);
    const minBudget = String(Math.max(0, Math.floor(priceNum * 0.7)));
    const maxBudget = String(Math.ceil(priceNum * 1.3));

    const [similar, sameBudget] = await Promise.all([
      this.db.licensePlate.findMany({
        where: { id: { not: plate.id }, published: true, status: 'AVAILABLE', deletedAt: null, OR: [{ provinceCode: plate.provinceCode }, { vehicleType: plate.vehicleType }] },
        include: { categories: { include: { category: true } } },
        take: 4,
        orderBy: { views: 'desc' },
      }),
      this.db.licensePlate.findMany({
        where: { id: { not: plate.id }, published: true, status: 'AVAILABLE', deletedAt: null, price: { gte: minBudget, lte: maxBudget } },
        include: { categories: { include: { category: true } } },
        take: 4,
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    return { ...plate, similar, sameBudget };
  }

  async categories() {
    const key = await this.cache.key('plates:categories', {});
    const cached = await this.cache.get<unknown[]>(key);
    if (cached) return cached;
    const rows = await this.db.plateCategory.findMany({
      where: { active: true, maps: { some: { plate: { published: true, status: 'AVAILABLE', deletedAt: null } } } },
      select: { slug: true, name: true, description: true, icon: true, _count: { select: { maps: true } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    await this.cache.set(key, rows, 300);
    return rows;
  }

  sitemap() {
    return this.db.licensePlate.findMany({
      where: { published: true, status: 'AVAILABLE', deletedAt: null },
      select: { slug: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: 50000,
    });
  }

  async compare(slugs: string) {
    const list = [...new Set(slugs.split(',').map((x) => x.trim()).filter(Boolean))];
    if (list.length < 2 || list.length > 4) throw new BadRequestException('Chọn từ 2 đến 4 biển số để so sánh');
    return this.db.licensePlate.findMany({
      where: { slug: { in: list }, published: true, status: 'AVAILABLE', deletedAt: null },
      include: { categories: { include: { category: true } } },
    });
  }

  async svg(slug: string, layout = 'AUTO') {
    const plate = await this.db.licensePlate.findFirst({
      where: { slug, deletedAt: null, OR: [{ status: 'AVAILABLE', published: true }, { status: 'SOLD' }] },
      select: { number: true, province: true, vehicleType: true },
    });
    if (!plate) throw new NotFoundException('Không tìm thấy biển số');
    return buildPlateSvg(plate.number, plate.province, layout, plate.vehicleType);
  }

  async webp(slug: string, layout = 'AUTO') {
    const svgStr = await this.svg(slug, layout);
    return sharp(Buffer.from(svgStr)).webp({ quality: 88 }).toBuffer();
  }

  async recordPublicView(slug: string, visitorSeed: string) {
    const plate = await this.db.licensePlate.findFirst({
      where: { slug, deletedAt: null, OR: [{ status: 'AVAILABLE', published: true }, { status: 'SOLD' }] },
      select: { id: true },
    });
    if (!plate) throw new NotFoundException('Không tìm thấy biển số');
    const visitorHash = createHash('sha256').update(visitorSeed).digest('hex');
    await this.db.$transaction([
      this.db.plateView.create({ data: { plateId: plate.id, visitorHash } }),
      this.db.licensePlate.update({ where: { id: plate.id }, data: { views: { increment: 1 } } }),
    ]);
    return { ok: true };
  }
}

@Controller('plates')
@UseGuards(RateLimitGuard)
export class PlatesController {
  constructor(private readonly plates: PlatesService) {}

  @Get()
  list(@Query() query: PlateQuery) {
    return this.plates.list(query);
  }

  @Get('categories')
  categories() {
    return this.plates.categories();
  }

  @Get('sitemap')
  sitemap() {
    return this.plates.sitemap();
  }

  @Get('compare')
  compare(@Query('slugs') slugs = '') {
    return this.plates.compare(slugs);
  }

  @Post(':slug/view')
  @RateLimit(30, 60000)
  recordView(@Param('slug') slug: string, @Req() req: Request) {
    const seed = `${req.ip ?? 'anon'}:${req.headers['user-agent'] ?? ''}`;
    return this.plates.recordPublicView(slug, seed);
  }

  @Get(':slug/image.svg')
  @Header('Content-Type', 'image/svg+xml; charset=utf-8')
  image(@Param('slug') slug: string, @Query('layout') layout = 'AUTO') {
    return this.plates.svg(slug, layout);
  }

  @Get(':slug/image.webp')
  async webp(@Param('slug') slug: string, @Query('layout') layout = 'AUTO', @Res() res: Response) {
    const buf = await this.plates.webp(slug, layout);
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(buf);
  }

  @Get(':slug')
  detail(@Param('slug') slug: string) {
    return this.plates.detail(slug);
  }
}
