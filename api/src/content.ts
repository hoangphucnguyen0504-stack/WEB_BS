import { Controller, Get, Injectable, NotFoundException, Param, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { BANNER_POSITIONS, BannerPosition } from './banner-upload';
import { PrismaService } from './prisma';

@Injectable()
export class ContentService {
  constructor(private db: PrismaService) {}

  banners(position?: string, homeShelfId?: string) {
    const now = new Date();
    const validPos = position && BANNER_POSITIONS.includes(position as BannerPosition) ? position : undefined;
    return this.db.banner.findMany({
      where: {
        active: true,
        ...(validPos ? { position: validPos } : {}),
        ...(homeShelfId ? { homeShelfId } : {}),
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
      orderBy: [{ position: 'asc' }, { shelfPlacement: 'asc' }, { sortOrder: 'asc' }, { updatedAt: 'desc' }],
    });
  }

  provinces() {
    return this.db.province.findMany({
      where: { active: true },
      include: { codes: { where: { active: true }, orderBy: { code: 'asc' } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  vehicleTypes() {
    return this.db.vehicleType.findMany({ where: { active: true }, orderBy: { name: 'asc' } });
  }

  branches() {
    return this.db.branch.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } });
  }

  menus() {
    return this.db.menu.findMany({ where: { visible: true }, orderBy: { sortOrder: 'asc' } });
  }

  homepageSections() {
    return this.db.homepageSection.findMany({ where: { visible: true }, orderBy: { sortOrder: 'asc' } });
  }

  async publicSettings() {
    const allowed = [
      'siteName',
      'hotline',
      'email',
      'zalo',
      'facebook',
      'floatingContactEnabled',
      'tiktok',
      'address',
      'footerText',
      'legalDisclaimer',
      'seoTitle',
      'seoDescription',
      'maintenanceMode',
      'bannerSliderAutoPlay',
      'bannerSliderIntervalMs',
      'homePlateShelves',
      'homeNewsConfig',
      'homeFeaturedListingsConfig',
    ];
    const rows = await this.db.setting.findMany({ where: { key: { in: allowed } } });
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
}

@Controller('banners')
export class BannersController {
  constructor(private service: ContentService) {}

  @Get()
  list(@Query('position') position?: string, @Query('homeShelfId') homeShelfId?: string) {
    return this.service.banners(position, homeShelfId);
  }

  @Get('media/:file')
  async media(@Param('file') file: string, @Res() res: Response) {
    if (!/^[a-zA-Z0-9._-]+\.(webp|png|jpe?g)$/i.test(file)) {
      throw new NotFoundException('Tệp hình ảnh không hợp lệ');
    }
    const dir = resolve(process.cwd(), 'uploads', 'banners');
    const target = resolve(dir, file);
    if (!target.startsWith(dir) || !existsSync(target)) {
      throw new NotFoundException('Không tìm thấy hình ảnh banner');
    }
    const buf = await readFile(target);
    const ext = file.split('.').pop()?.toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/webp';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(buf);
  }
}

@Controller('public')
export class PublicRefController {
  constructor(private service: ContentService) {}
  @Get('provinces') provinces() { return this.service.provinces(); }
  @Get('vehicle-types') vehicleTypes() { return this.service.vehicleTypes(); }
  @Get('branches') branches() { return this.service.branches(); }
  @Get('menus') menus() { return this.service.menus(); }
  @Get('homepage-sections') homepageSections() { return this.service.homepageSections(); }
  @Get('settings') settings() { return this.service.publicSettings(); }
}
