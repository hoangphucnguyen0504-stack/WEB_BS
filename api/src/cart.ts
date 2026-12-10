import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';
import { randomBytes } from 'node:crypto';
import { Request } from 'express';
import { PrismaService } from './prisma';
import { AccessGuard, AuthService, CurrentPrincipal, extractAccessToken, Principal } from './auth';
import { verifyTurnstileToken } from './consultations';
import { RateLimit, RateLimitGuard } from './rate-limit';

export const ACTIVE_TX_STATUSES = ['DRAFT', 'DOCUMENT_REVIEW', 'DEPOSITED', 'IN_PROGRESS'] as const;

export type PlateAvailability = {
  available: boolean;
  reasonCode: 'AVAILABLE' | 'LOCKED' | 'CONSULTING' | 'SOLD' | 'HIDDEN';
  reasonLabel: string;
};

export function evaluateCartAvailability(plate: {
  status: string;
  published: boolean;
  deletedAt: Date | null;
  activeTxCount: number;
}): PlateAvailability {
  if (plate.deletedAt !== null) {
    return { available: false, reasonCode: 'HIDDEN', reasonLabel: 'Biển số đã bị gỡ khỏi kho' };
  }
  if (plate.status === 'SOLD') {
    return { available: false, reasonCode: 'SOLD', reasonLabel: 'Biển số đã giao dịch hoàn tất' };
  }
  if (plate.status === 'RESERVED' || plate.status === 'TRANSACTING' || plate.activeTxCount > 0) {
    return {
      available: false,
      reasonCode: 'LOCKED',
      reasonLabel: 'Biển số đang được giữ chỗ hoặc xử lý giao dịch bởi khách khác',
    };
  }
  if (plate.status === 'CONSULTING') {
    return {
      available: false,
      reasonCode: 'CONSULTING',
      reasonLabel: 'Biển số đang được tư vấn hồ sơ trực tiếp',
    };
  }
  if (plate.status !== 'AVAILABLE' || !plate.published) {
    return { available: false, reasonCode: 'HIDDEN', reasonLabel: 'Biển số hiện tạm ngừng công khai' };
  }
  return { available: true, reasonCode: 'AVAILABLE', reasonLabel: 'Sẵn sàng tư vấn & xác minh' };
}

class GuestCartItemInput {
  @IsString() @Length(3, 180) slug!: string;
  @IsOptional() @IsString() @Matches(/^\d{1,15}$/) addedPrice?: string;
  @IsOptional() @IsBoolean() selected?: boolean;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

class ResolveCartDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => GuestCartItemInput)
  items!: GuestCartItemInput[];
}

class AddCartItemDto {
  @IsString() @Length(3, 180) slug!: string;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

class UpdateCartItemDto {
  @IsOptional() @IsBoolean() selected?: boolean;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

class SelectAllDto {
  @IsBoolean() selected!: boolean;
}

class CartCheckoutDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsString({ each: true })
  slugs!: string[];

  @IsIn(['CONSULTATION', 'HOLD_REQUEST'])
  intent!: 'CONSULTATION' | 'HOLD_REQUEST';

  @IsString() @Length(2, 120) name!: string;
  @IsString()
  @Matches(/^[0-9]{10}$/, { message: 'Vui lòng nhập đúng 10 chữ số, ví dụ 0912345678.' })
  phone!: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @Length(0, 80) province?: string;
  @IsOptional() @IsString() @Length(0, 40) contactMethod?: string;
  @IsOptional() @IsString() @Length(0, 2000) note?: string;
  @IsBoolean() legalAcknowledged!: boolean;
  @IsOptional() @IsString() @Length(0, 4096) captchaToken?: string;
}

export type CartSnapshotItem = {
  id: string;
  slug: string;
  sku: string;
  number: string;
  province: string;
  vehicleType: string;
  currentPrice: string;
  originalPrice: string | null;
  addedPrice: string;
  priceChanged: boolean;
  status: string;
  published: boolean;
  vip: boolean;
  available: boolean;
  reasonCode: PlateAvailability['reasonCode'];
  reasonLabel: string;
  selected: boolean;
  note: string | null;
  categories: string[];
  addedAt: string;
};

export type CartSnapshot = {
  items: CartSnapshotItem[];
  count: number;
  availableCount: number;
  unavailableCount: number;
  selectedCount: number;
  priceChangedCount: number;
  selectedTotal: string;
  availableTotal: string;
  legalNotice: string;
};

const CART_LEGAL_NOTICE =
  'Thêm biển số vào giỏ hàng không đồng nghĩa với việc giữ chỗ thành công. Biển số chỉ được giữ chỗ sau khi hồ sơ và điều kiện giao dịch được xác minh hợp lệ.';

function buildSnapshot(rows: CartSnapshotItem[]): CartSnapshot {
  let availableCount = 0;
  let unavailableCount = 0;
  let selectedCount = 0;
  let priceChangedCount = 0;
  let selectedTotal = 0n;
  let availableTotal = 0n;

  for (const item of rows) {
    const cur = BigInt(item.currentPrice);
    if (item.priceChanged) priceChangedCount++;
    if (item.available) {
      availableCount++;
      availableTotal += cur;
      if (item.selected) {
        selectedCount++;
        selectedTotal += cur;
      }
    } else {
      unavailableCount++;
    }
  }

  return {
    items: rows,
    count: rows.length,
    availableCount,
    unavailableCount,
    selectedCount,
    priceChangedCount,
    selectedTotal: selectedTotal.toString(),
    availableTotal: availableTotal.toString(),
    legalNotice: CART_LEGAL_NOTICE,
  };
}

@Injectable()
export class CartService {
  constructor(private db: PrismaService, private auth: AuthService) {}

  async resolveOptionalUser(req: Request): Promise<Principal | undefined> {
    const token = extractAccessToken(req);
    if (!token) return undefined;
    try {
      const principal = this.auth.verify(token);
      const user = await this.db.user.findUnique({ where: { id: principal.id }, select: { status: true } });
      return user?.status === 'ACTIVE' ? principal : undefined;
    } catch {
      return undefined;
    }
  }

  private hydrateDbRow(row: {
    id: string;
    addedPrice: { toString(): string };
    selected: boolean;
    note: string | null;
    createdAt: Date;
    plate: {
      slug: string;
      sku: string;
      number: string;
      province: string;
      vehicleType: string;
      price: { toString(): string };
      originalPrice: { toString(): string } | null;
      status: string;
      published: boolean;
      vip: boolean;
      deletedAt: Date | null;
      categories: { category: { name: string } }[];
      transactions: { id: string }[];
    };
  }): CartSnapshotItem {
    const availability = evaluateCartAvailability({
      status: row.plate.status,
      published: row.plate.published,
      deletedAt: row.plate.deletedAt,
      activeTxCount: row.plate.transactions.length,
    });
    const currentPrice = row.plate.price.toString();
    const addedPrice = row.addedPrice.toString();
    return {
      id: row.id,
      slug: row.plate.slug,
      sku: row.plate.sku,
      number: row.plate.number,
      province: row.plate.province,
      vehicleType: row.plate.vehicleType,
      currentPrice,
      originalPrice: row.plate.originalPrice?.toString() ?? null,
      addedPrice,
      priceChanged: availability.available && currentPrice !== addedPrice,
      status: row.plate.status,
      published: row.plate.published,
      vip: row.plate.vip,
      available: availability.available,
      reasonCode: availability.reasonCode,
      reasonLabel: availability.reasonLabel,
      selected: availability.available ? row.selected : false,
      note: row.note,
      categories: row.plate.categories.map((c) => c.category.name),
      addedAt: row.createdAt.toISOString(),
    };
  }

  async resolveGuest(input: ResolveCartDto): Promise<CartSnapshot> {
    if (!input.items?.length) return buildSnapshot([]);
    const deduped = new Map<string, GuestCartItemInput>();
    for (const raw of input.items) {
      const slug = raw.slug.trim().toLowerCase();
      if (slug && !deduped.has(slug)) deduped.set(slug, { ...raw, slug });
    }
    const slugs = [...deduped.keys()];
    const plates = await this.db.licensePlate.findMany({
      where: { slug: { in: slugs } },
      include: {
        categories: { include: { category: { select: { name: true } } } },
        transactions: { where: { status: { in: [...ACTIVE_TX_STATUSES] } }, select: { id: true } },
      },
    });
    const bySlug = new Map(plates.map((p) => [p.slug.toLowerCase(), p]));
    const items: CartSnapshotItem[] = [];

    for (const [slug, guest] of deduped.entries()) {
      const p = bySlug.get(slug);
      if (!p) continue;
      const availability = evaluateCartAvailability({
        status: p.status,
        published: p.published,
        deletedAt: p.deletedAt,
        activeTxCount: p.transactions.length,
      });
      const currentPrice = p.price.toString();
      const addedPrice = guest.addedPrice ?? currentPrice;
      items.push({
        id: `guest:${p.slug}`,
        slug: p.slug,
        sku: p.sku,
        number: p.number,
        province: p.province,
        vehicleType: p.vehicleType,
        currentPrice,
        originalPrice: p.originalPrice?.toString() ?? null,
        addedPrice,
        priceChanged: availability.available && currentPrice !== addedPrice,
        status: p.status,
        published: p.published,
        vip: p.vip,
        available: availability.available,
        reasonCode: availability.reasonCode,
        reasonLabel: availability.reasonLabel,
        selected: availability.available ? guest.selected !== false : false,
        note: guest.note ?? null,
        categories: p.categories.map((c) => c.category.name),
        addedAt: new Date().toISOString(),
      });
    }
    return buildSnapshot(items);
  }

  async getCart(userId: string): Promise<CartSnapshot> {
    const rows = await this.db.cartItem.findMany({
      where: { userId },
      include: {
        plate: {
          include: {
            categories: { include: { category: { select: { name: true } } } },
            transactions: { where: { status: { in: [...ACTIVE_TX_STATUSES] } }, select: { id: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return buildSnapshot(rows.map((r) => this.hydrateDbRow(r)));
  }

  async addItem(userId: string, input: AddCartItemDto) {
    const slug = input.slug.trim().toLowerCase();
    const plate = await this.db.licensePlate.findFirst({
      where: { slug },
      include: { transactions: { where: { status: { in: [...ACTIVE_TX_STATUSES] } }, select: { id: true } } },
    });
    if (!plate) throw new NotFoundException('Không tìm thấy biển số');
    const availability = evaluateCartAvailability({
      status: plate.status,
      published: plate.published,
      deletedAt: plate.deletedAt,
      activeTxCount: plate.transactions.length,
    });
    if (!availability.available) {
      throw new ConflictException(availability.reasonLabel);
    }

    const existing = await this.db.cartItem.findUnique({ where: { userId_plateId: { userId, plateId: plate.id } } });
    if (existing) {
      const snapshot = await this.getCart(userId);
      return {
        added: false,
        alreadyInCart: true,
        message: `Biển số ${plate.number} đã có trong giỏ hàng`,
        snapshot,
      };
    }

    await this.db.cartItem.create({
      data: {
        userId,
        plateId: plate.id,
        addedPrice: plate.price.toString(),
        selected: true,
        note: input.note?.trim() || null,
      },
    });
    const snapshot = await this.getCart(userId);
    return {
      added: true,
      alreadyInCart: false,
      message: `Đã thêm biển số ${plate.number} vào giỏ hàng`,
      snapshot,
    };
  }

  async updateItem(userId: string, slug: string, input: UpdateCartItemDto) {
    const plate = await this.db.licensePlate.findFirst({ where: { slug: slug.trim().toLowerCase() }, select: { id: true } });
    if (!plate) throw new NotFoundException('Không tìm thấy biển số');
    const existing = await this.db.cartItem.findUnique({ where: { userId_plateId: { userId, plateId: plate.id } } });
    if (!existing) throw new NotFoundException('Biển số không nằm trong giỏ hàng');

    await this.db.cartItem.update({
      where: { id: existing.id },
      data: {
        ...(input.selected !== undefined ? { selected: input.selected } : {}),
        ...(input.note !== undefined ? { note: input.note.trim() || null } : {}),
      },
    });
    return this.getCart(userId);
  }

  async selectAll(userId: string, selected: boolean) {
    await this.db.cartItem.updateMany({ where: { userId }, data: { selected } });
    return this.getCart(userId);
  }

  async removeItem(userId: string, slug: string) {
    const plate = await this.db.licensePlate.findFirst({ where: { slug: slug.trim().toLowerCase() }, select: { id: true } });
    if (plate) {
      await this.db.cartItem.deleteMany({ where: { userId, plateId: plate.id } });
    }
    return this.getCart(userId);
  }

  async removeUnavailable(userId: string) {
    const current = await this.getCart(userId);
    const unavailableIds = current.items.filter((i) => !i.available).map((i) => i.id);
    if (unavailableIds.length > 0) {
      await this.db.cartItem.deleteMany({ where: { userId, id: { in: unavailableIds } } });
    }
    return this.getCart(userId);
  }

  async syncCart(userId: string, input: ResolveCartDto) {
    const deduped = new Map<string, GuestCartItemInput>();
    for (const raw of input.items ?? []) {
      const slug = raw.slug.trim().toLowerCase();
      if (slug && !deduped.has(slug)) deduped.set(slug, { ...raw, slug });
    }
    if (deduped.size > 0) {
      const plates = await this.db.licensePlate.findMany({
        where: { slug: { in: [...deduped.keys()] } },
        include: { transactions: { where: { status: { in: [...ACTIVE_TX_STATUSES] } }, select: { id: true } } },
      });
      for (const p of plates) {
        const avail = evaluateCartAvailability({
          status: p.status,
          published: p.published,
          deletedAt: p.deletedAt,
          activeTxCount: p.transactions.length,
        });
        if (!avail.available) continue;
        const guest = deduped.get(p.slug.toLowerCase());
        await this.db.cartItem.upsert({
          where: { userId_plateId: { userId, plateId: p.id } },
          update: {},
          create: {
            userId,
            plateId: p.id,
            addedPrice: guest?.addedPrice ?? p.price.toString(),
            selected: guest?.selected !== false,
            note: guest?.note?.trim() || null,
          },
        });
      }
    }
    return this.getCart(userId);
  }

  async checkout(input: CartCheckoutDto, principal?: Principal) {
    if (!input.legalAcknowledged) {
      throw new BadRequestException('Vui lòng xác nhận hiểu rõ điều kiện pháp lý và cơ chế giữ chỗ trước khi gửi yêu cầu');
    }
    if (!principal) {
      await verifyTurnstileToken(input.captchaToken, false);
    }

    const slugs = [...new Set(input.slugs.map((s) => s.trim().toLowerCase()).filter(Boolean))];
    if (!slugs.length) throw new BadRequestException('Vui lòng chọn ít nhất một biển số trong giỏ hàng');

    const phone = input.phone.replace(/\s+/g, '');
    const source = input.intent === 'HOLD_REQUEST' ? 'CART_HOLD_REQUEST' : 'CART_CONSULTATION';
    const intentLabel =
      input.intent === 'HOLD_REQUEST'
        ? 'Đề nghị giữ chỗ & xác minh pháp lý từ Giỏ hàng'
        : 'Yêu cầu tư vấn từ Giỏ hàng';
    const batchCode = `REQ-${randomBytes(4).toString('hex').toUpperCase()}`;

    return this.db.$transaction(async (tx) => {
      const plates = await tx.licensePlate.findMany({
        where: { slug: { in: slugs } },
        include: { transactions: { where: { status: { in: [...ACTIVE_TX_STATUSES] } }, select: { id: true } } },
      });
      const bySlug = new Map(plates.map((p) => [p.slug.toLowerCase(), p]));

      const blockedNumbers: string[] = [];
      const validPlates: typeof plates = [];
      for (const slug of slugs) {
        const plate = bySlug.get(slug);
        if (!plate) {
          blockedNumbers.push(slug);
          continue;
        }
        const avail = evaluateCartAvailability({
          status: plate.status,
          published: plate.published,
          deletedAt: plate.deletedAt,
          activeTxCount: plate.transactions.length,
        });
        if (!avail.available) {
          blockedNumbers.push(`${plate.number} (${avail.reasonLabel})`);
          continue;
        }
        validPlates.push(plate);
      }

      if (blockedNumbers.length > 0) {
        throw new ConflictException(
          `Không thể tiếp nhận vì có biển số không còn khả dụng hoặc đang giao dịch với khách khác: ${blockedNumbers.join('; ')}. Vui lòng cập nhật lại giỏ hàng.`,
        );
      }

      const linkedCustomer = principal
        ? await tx.customer.findUnique({ where: { userId: principal.id } })
        : null;
      const existingCustomer = linkedCustomer ?? await tx.customer.findUnique({ where: { phone } });
      if (principal && existingCustomer?.userId && existingCustomer.userId !== principal.id) {
        throw new ConflictException('Số điện thoại này đã được liên kết với tài khoản khác. Vui lòng dùng số điện thoại của bạn.');
      }
      const customer = linkedCustomer && linkedCustomer.phone !== phone
        ? linkedCustomer
        : existingCustomer
        ? await tx.customer.update({
            where: { id: existingCustomer.id },
            data: {
              name: input.name.trim(),
              ...(input.email ? { email: input.email } : {}),
              ...(input.province ? { province: input.province } : {}),
              ...(!existingCustomer.userId && principal ? { userId: principal.id } : {}),
            },
          })
        : await tx.customer.create({
            data: {
              name: input.name.trim(),
              phone,
              email: input.email,
              province: input.province,
              source: 'CART',
              userId: principal?.id,
            },
          });

      const createdRequests = [];
      for (const plate of validPlates) {
        const msgParts = [
          `[${batchCode}] ${intentLabel}`,
          `Giá niêm yết tại thời điểm gửi: ${Number(plate.price).toLocaleString('vi-VN')} ₫`,
          input.note?.trim() ? `Ghi chú khách hàng: ${input.note.trim()}` : '',
        ].filter(Boolean);

        const reqRow = await tx.consultationRequest.create({
          data: {
            name: input.name.trim(),
            phone,
            email: input.email,
            province: input.province ?? plate.province,
            vehicleType: plate.vehicleType,
            plateNumber: plate.number,
            plateId: plate.id,
            budgetRange: `${Number(plate.price).toLocaleString('vi-VN')} ₫`,
            contactMethod: input.contactMethod ?? 'PHONE',
            message: msgParts.join(' · '),
            source,
            status: 'NEW',
            customerId: customer.id,
          },
          select: { id: true, status: true, createdAt: true, plateNumber: true },
        });
        await tx.consultationHistory.create({
          data: {
            consultationId: reqRow.id,
            toStatus: 'NEW',
            note: `${intentLabel} (${batchCode})`,
            changedById: principal?.id,
          },
        });
        createdRequests.push(reqRow);
      }

      await tx.customerActivity.create({
        data: {
          customerId: customer.id,
          actorId: principal?.id,
          kind: 'cart_checkout',
          note: `${intentLabel} (${batchCode}) cho ${validPlates.map((p) => p.number).join(', ')}`,
        },
      });

      const recipients = await tx.user.findMany({
        where: { status: 'ACTIVE', roles: { some: { role: { slug: { not: 'customer' } } } } },
        select: { id: true },
      });
      if (recipients.length) await tx.notification.createMany({
        data: recipients.map(({ id }) => ({
          userId: id,
          type: 'CART_REQUEST',
          title: `${intentLabel} (${batchCode})`,
          message: `Có yêu cầu mới từ giỏ hàng cho ${validPlates.length} biển số.`,
          linkUrl: '/admin',
        })),
      });

      if (principal) {
        await tx.cartItem.deleteMany({
          where: { userId: principal.id, plateId: { in: validPlates.map((p) => p.id) } },
        });
        await tx.activityLog.create({
          data: {
            userId: principal.id,
            action: 'cart.checkout',
            entity: 'consultation_request',
            detail: { batchCode, intent: input.intent, plates: validPlates.map((p) => p.number) },
          },
        });
      }

      return {
        batchCode,
        intent: input.intent,
        count: createdRequests.length,
        plates: validPlates.map((p) => ({ slug: p.slug, number: p.number, price: p.price.toString() })),
        requests: createdRequests,
        message:
          input.intent === 'HOLD_REQUEST'
            ? `Đã ghi nhận đề nghị giữ chỗ (${batchCode}). Chuyên viên sẽ xác minh điều kiện pháp lý và khóa biển số trên hệ thống sau khi kiểm tra hồ sơ.`
            : `Đã ghi nhận yêu cầu tư vấn từ giỏ hàng (${batchCode}). Chuyên viên sẽ liên hệ trong thời gian sớm nhất.`,
      };
    }).catch((error: unknown) => {
      const failure = error as { code?: string; meta?: { modelName?: string } };
      if (failure.code === 'P2002' && failure.meta?.modelName === 'Customer') {
        throw new ConflictException('Hồ sơ khách hàng vừa thay đổi. Vui lòng gửi lại yêu cầu.');
      }
      throw error;
    });
  }
}

@Controller('cart')
@UseGuards(RateLimitGuard)
export class CartController {
  constructor(private readonly service: CartService) {}

  @Post('resolve')
  @RateLimit(60, 60000)
  resolve(@Body() body: ResolveCartDto) {
    return this.service.resolveGuest(body);
  }

  @Get()
  @UseGuards(AccessGuard)
  getCart(@CurrentPrincipal() user: Principal) {
    return this.service.getCart(user.id);
  }

  @Post('items')
  @UseGuards(AccessGuard)
  addItem(@CurrentPrincipal() user: Principal, @Body() body: AddCartItemDto) {
    return this.service.addItem(user.id, body);
  }

  @Patch('items/:slug')
  @UseGuards(AccessGuard)
  updateItem(@CurrentPrincipal() user: Principal, @Param('slug') slug: string, @Body() body: UpdateCartItemDto) {
    return this.service.updateItem(user.id, slug, body);
  }

  @Patch('select-all')
  @UseGuards(AccessGuard)
  selectAll(@CurrentPrincipal() user: Principal, @Body() body: SelectAllDto) {
    return this.service.selectAll(user.id, body.selected);
  }

  @Delete('items/:slug')
  @UseGuards(AccessGuard)
  removeItem(@CurrentPrincipal() user: Principal, @Param('slug') slug: string) {
    return this.service.removeItem(user.id, slug);
  }

  @Delete('unavailable')
  @UseGuards(AccessGuard)
  removeUnavailable(@CurrentPrincipal() user: Principal) {
    return this.service.removeUnavailable(user.id);
  }

  @Post('sync')
  @UseGuards(AccessGuard)
  sync(@CurrentPrincipal() user: Principal, @Body() body: ResolveCartDto) {
    return this.service.syncCart(user.id, body);
  }

  @Post('checkout')
  @RateLimit(10, 60000)
  async checkout(@Body() body: CartCheckoutDto, @Req() req: Request) {
    const principal = await this.service.resolveOptionalUser(req);
    return this.service.checkout(body, principal);
  }
}
