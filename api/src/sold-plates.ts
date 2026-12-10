import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode,
  ForbiddenException, Injectable, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { AccessGuard, CurrentPrincipal, PermissionGuard, Principal, RequirePermissions } from './auth';
import { PostsService, sanitizePostHtml, stripHtmlToText } from './posts';
import { PrismaService } from './prisma';

const eligiblePlate = { status: 'SOLD', deletedAt: null } as const;
const plateFields = {
  id: true, slug: true, number: true, vehicleType: true, province: true, status: true, deletedAt: true,
} satisfies Prisma.LicensePlateSelect;
const publicPlateFields = { slug: true, number: true, vehicleType: true, province: true } as const;
const pageSize = 24;

class ArticleQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['CAR', 'MOTORBIKE']) vehicleType?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100_000) page = 1;
}

class PlateQuery {
  @IsOptional() @IsString() @MaxLength(32) q?: string;
}

class ArticleContent {
  @IsString() @MaxLength(190) title!: string;
  @IsString() @MaxLength(200_000) content!: string;
}

class CreateArticle extends ArticleContent {
  @IsString() @MaxLength(191) plateId!: string;
}

class ArticleVisibility {
  @IsBoolean() visible!: boolean;
}

function plateSearch(query: string): Prisma.LicensePlateWhereInput[] {
  const normalized = query.normalize('NFKC').replace(/[^a-z0-9]/gi, '').toUpperCase();
  return [
    { number: { contains: query } },
    ...(normalized ? [{ normalizedNumber: { contains: normalized } }] : []),
  ];
}

@Injectable()
export class SoldPlatesService {
  constructor(private readonly db: PrismaService) {}

  async list(query: ArticleQuery, admin = false) {
    const q = query.q?.trim();
    const where: Prisma.SoldPlateArticleWhereInput = {
      ...(admin ? {} : { visible: true }),
      plate: { ...(admin ? {} : eligiblePlate), vehicleType: query.vehicleType },
      ...(q ? { OR: [{ title: { contains: q } }, { plate: { OR: plateSearch(q) } }] } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.soldPlateArticle.findMany({
        where, skip: (query.page - 1) * pageSize, take: pageSize,
        orderBy: admin ? [{ updatedAt: 'desc' }, { id: 'desc' }] : [{ publishedAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true, title: true, publishedAt: true,
          ...(admin ? { visible: true } : {}),
          plate: { select: admin ? plateFields : publicPlateFields },
        },
      }),
      this.db.soldPlateArticle.count({ where }),
    ]);
    return { items, total, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  async publicDetail(slug: string) {
    const article = await this.db.soldPlateArticle.findFirst({
      where: { visible: true, plate: { slug, ...eligiblePlate } },
      select: { title: true, content: true, publishedAt: true, plate: { select: publicPlateFields } },
    });
    if (!article) throw new NotFoundException('Không tìm thấy bài viết');
    return article;
  }

  async adminDetail(id: string) {
    const article = await this.db.soldPlateArticle.findUnique({ where: { id }, include: { plate: { select: plateFields } } });
    if (!article) throw new NotFoundException('Không tìm thấy bài viết');
    return article;
  }

  candidates(q: string) {
    const search = q.trim();
    return this.db.licensePlate.findMany({
      where: { ...eligiblePlate, soldArticle: null, ...(search ? { OR: plateSearch(search) } : {}) },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 30, select: plateFields,
    });
  }

  preview(input: ArticleContent) {
    return { title: input.title.trim(), content: sanitizePostHtml(input.content) };
  }

  private validateContent(input: ArticleContent) {
    const data = this.preview(input);
    if (!data.title) throw new BadRequestException('Vui lòng nhập tiêu đề');
    if (!stripHtmlToText(data.content).trim() && !/<(?:img|iframe|video)\b/i.test(data.content)) {
      throw new BadRequestException('Vui lòng nhập nội dung bài viết');
    }
    return data;
  }

  async create(input: CreateArticle, userId: string) {
    const data = this.validateContent(input);
    return this.db.$transaction(async tx => {
      const plate = await tx.licensePlate.findFirst({ where: { id: input.plateId, ...eligiblePlate }, select: { id: true } });
      if (!plate) throw new BadRequestException('Hãy chọn biển số đã giao dịch trong kho');
      const article = await tx.soldPlateArticle.create({ data: { ...data, plateId: plate.id } });
      await this.audit(tx, userId, 'create', article.id);
      return article;
    }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Biển số này đã có bài viết');
      }
      throw error;
    });
  }

  async update(id: string, input: ArticleContent, userId: string) {
    const data = this.validateContent(input);
    return this.db.$transaction(async tx => {
      const canPublish = await tx.userRole.findFirst({
        where: {
          userId,
          role: { OR: [{ slug: 'super-admin' }, { rolePermissions: { some: { permission: { key: 'sold-plates.publish' } } } }] },
        },
        select: { userId: true },
      });
      const result = await tx.soldPlateArticle.updateMany({ where: { id, ...(canPublish ? {} : { visible: false }) }, data });
      if (!result.count) {
        const current = await tx.soldPlateArticle.findUnique({ where: { id }, select: { visible: true } });
        if (current?.visible && !canPublish) throw new ForbiddenException('Cần quyền xuất bản để sửa bài viết đang hiển thị');
        throw new NotFoundException('Không tìm thấy bài viết');
      }
      await this.audit(tx, userId, 'update', id);
    });
  }

  async setVisibility(id: string, visible: boolean, userId: string) {
    return this.db.$transaction(async tx => {
      const current = await tx.soldPlateArticle.findUnique({ where: { id }, select: { visible: true, publishedAt: true } });
      if (!current) throw new NotFoundException('Không tìm thấy bài viết');
      const result = await tx.soldPlateArticle.updateMany({
        where: { id, ...(visible ? { plate: eligiblePlate } : {}) },
        data: { visible, publishedAt: visible ? current.publishedAt ?? new Date() : current.publishedAt },
      });
      if (!result.count) throw new ConflictException('Biển số không còn ở trạng thái đã giao dịch hoặc bài viết đã bị xóa');
      if (current.visible !== visible) await this.audit(tx, userId, visible ? 'publish' : 'hide', id);
    });
  }

  async remove(id: string, userId: string) {
    return this.db.$transaction(async tx => {
      const result = await tx.soldPlateArticle.deleteMany({ where: { id } });
      if (!result.count) throw new NotFoundException('Không tìm thấy bài viết');
      await this.audit(tx, userId, 'delete', id);
    });
  }

  private audit(tx: Prisma.TransactionClient, userId: string, action: string, entityId: string) {
    return tx.activityLog.create({ data: { userId, action: `sold-plate.${action}`, entity: 'sold_plate_article', entityId } });
  }
}

@Controller('sold-plates')
export class SoldPlatesController {
  constructor(private readonly service: SoldPlatesService) {}

  @Get() list(@Query() query: ArticleQuery) {
    return this.service.list(query);
  }

  @Get(':slug') detail(@Param('slug') slug: string) {
    return this.service.publicDetail(slug);
  }
}

@Controller('admin/sold-plates')
@UseGuards(AccessGuard, PermissionGuard)
export class AdminSoldPlatesController {
  constructor(private readonly service: SoldPlatesService, private readonly posts: PostsService) {}

  @Get() @RequirePermissions('sold-plates.read')
  list(@Query() query: ArticleQuery) {
    return this.service.list(query, true);
  }

  @Get('candidates') @RequirePermissions('sold-plates.read', 'sold-plates.manage')
  candidates(@Query() query: PlateQuery) {
    return this.service.candidates(query.q ?? '');
  }

  @Get(':id') @RequirePermissions('sold-plates.read')
  detail(@Param('id') id: string) {
    return this.service.adminDetail(id);
  }

  @Post('preview') @HttpCode(200) @RequirePermissions('sold-plates.read', 'sold-plates.manage')
  preview(@Body() input: ArticleContent) {
    return this.service.preview(input);
  }

  @Post('upload') @RequirePermissions('sold-plates.read', 'sold-plates.manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  upload(@UploadedFile() file: { originalname: string; buffer: Buffer; size: number } | undefined, @CurrentPrincipal() principal: Principal) {
    return this.posts.uploadMedia(file, principal);
  }

  @Post() @RequirePermissions('sold-plates.read', 'sold-plates.manage')
  create(@Body() input: CreateArticle, @CurrentPrincipal() principal: Principal) {
    return this.service.create(input, principal.id);
  }

  @Patch(':id') @HttpCode(204) @RequirePermissions('sold-plates.read', 'sold-plates.manage')
  update(@Param('id') id: string, @Body() input: ArticleContent, @CurrentPrincipal() principal: Principal) {
    return this.service.update(id, input, principal.id);
  }

  @Patch(':id/visibility') @HttpCode(204) @RequirePermissions('sold-plates.read', 'sold-plates.publish')
  visibility(@Param('id') id: string, @Body() input: ArticleVisibility, @CurrentPrincipal() principal: Principal) {
    return this.service.setVisibility(id, input.visible, principal.id);
  }

  @Delete(':id') @HttpCode(204) @RequirePermissions('sold-plates.read', 'sold-plates.manage', 'sold-plates.publish')
  remove(@Param('id') id: string, @CurrentPrincipal() principal: Principal) {
    return this.service.remove(id, principal.id);
  }
}
