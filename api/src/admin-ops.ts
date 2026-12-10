import { BadRequestException, ConflictException, Body, Controller, Delete, ForbiddenException, Get, Injectable, NotFoundException, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsObject, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { PrismaService } from './prisma';
import { RedisService } from './redis';
import { AccessGuard, CurrentPrincipal, PermissionGuard, Principal, RequirePermissions } from './auth';
import { syncListingsAfterInventoryChange } from './listings';

class PaymentInputDto {
  @IsString() @Matches(/^\d{1,15}$/) amount!: string;
  @IsOptional() @IsString() @Length(2, 40) method?: string;
  @IsOptional() @IsString() @Length(0, 500) @Matches(/^(\/|https:\/\/)/) proofUrl?: string;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}

class RefundInputDto {
  @IsString() @Matches(/^\d{1,15}$/) amount!: string;
  @IsString() @Length(3, 500) reason!: string;
}

class ProvinceDto {
  @IsString() @Length(2, 100) name!: string;
  @IsString() @Matches(/^[a-z0-9-]+$/) slug!: string;
  @IsOptional() @IsString() region?: string;
  @IsOptional() @Type(() => Number) @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

class ProvinceCodeDto {
  @IsString() @Length(1, 16) code!: string;
  @IsOptional() @IsBoolean() isHistorical?: boolean;
  @IsOptional() @IsString() note?: string;
}

class RuleDto {
  @IsString() @Matches(/^[a-z0-9-]+$/) slug!: string;
  @IsString() @Length(2, 100) name!: string;
  @IsString() @Length(1, 255) pattern!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @Type(() => Number) @IsInt() priority?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

class FengShuiRuleDto {
  @IsString() @Length(2, 80) key!: string;
  @IsString() @Length(2, 40) category!: string;
  @IsString() @Length(2, 120) title!: string;
  @IsOptional() @IsString() element?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) weight?: number;
  @IsString() @Length(2, 2000) description!: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

class BranchDto {
  @IsString() @Length(2, 160) name!: string;
  @IsString() @Length(5, 300) address!: string;
  @IsString() @Length(8, 32) hotline!: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() zalo?: string;
  @IsOptional() @IsString() hours?: string;
  @IsOptional() @IsString() @Matches(/^(\/|https:\/\/)/) mapUrl?: string;
  @IsOptional() @IsString() manager?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() sortOrder?: number;
}

class MenuDto {
  @IsString() @Length(1, 80) label!: string;
  @IsString() @Length(1, 255) href!: string;
  @IsOptional() @IsString() location?: string;
  @IsOptional() @Type(() => Number) @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() visible?: boolean;
}

class SectionDto {
  @IsString() @Length(2, 160) title!: string;
  @IsOptional() @IsString() subtitle?: string;
  @IsOptional() @Type(() => Number) @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() visible?: boolean;
}

class SettingsDto {
  @IsObject() entries!: Record<string, unknown>;
}

class CustomerNoteDto {
  @IsString() @Length(1, 2000) content!: string;
  @IsOptional() @IsString() remindAt?: string;
}

class CustomerTagDto {
  @IsString() @Length(1, 60) tag!: string;
}

function balanceAfterReceipt(transaction: { salePrice: { toString(): string }; paidAmount: { toString(): string } }, amount: string) {
  const receipt = BigInt(amount);
  const paid = BigInt(transaction.paidAmount.toString());
  const price = BigInt(transaction.salePrice.toString());
  if (receipt <= 0n) throw new BadRequestException('Số tiền phải lớn hơn 0');
  if (paid >= price) throw new ConflictException('Giao dịch đã thu đủ hoặc thu vượt giá bán.');
  if (receipt > price - paid) {
    throw new ConflictException(`Khoản thu vượt số tiền còn phải thanh toán (${(price - paid).toLocaleString('vi-VN')} ₫).`);
  }
  return { paid: paid + receipt, remaining: price - paid - receipt };
}

@Injectable()
export class AdminOpsService {
  constructor(private db: PrismaService, private cache: RedisService) {}

  async createDeposit(transactionId: string, input: PaymentInputDto, principal: Principal) {
    const txRow = await this.db.transaction.findUnique({ where: { id: transactionId } });
    if (!txRow) throw new NotFoundException('Không tìm thấy giao dịch');
    if (['COMPLETED', 'CANCELLED', 'REFUNDED'].includes(txRow.status)) {
      throw new BadRequestException('Không thể ghi nhận đặt cọc cho giao dịch đã đóng');
    }
    balanceAfterReceipt(txRow, input.amount);
    return this.db.$transaction(async (tx) => {
      const dep = await tx.deposit.create({
        data: { transactionId, amount: input.amount, method: input.method ?? 'BANK_TRANSFER', proofUrl: input.proofUrl, note: input.note },
      });
      await tx.activityLog.create({ data: { userId: principal.id, action: 'deposit.create', entity: 'deposit', entityId: dep.id, detail: { transactionId, amount: input.amount } } });
      return dep;
    });
  }

  async verifyDeposit(id: string, principal: Principal) {
    const dep = await this.db.deposit.findUnique({ where: { id } });
    if (!dep) throw new NotFoundException('Không tìm thấy khoản đặt cọc');
    if (dep.status === 'VERIFIED') throw new BadRequestException('Khoản đặt cọc đã được xác nhận trước đó');
    return this.db.$transaction(async (tx) => {
      const claim = await tx.deposit.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'VERIFIED', verifiedById: principal.id, verifiedAt: new Date() } });
      if (claim.count !== 1) throw new ConflictException('Khoản thu không còn chờ xác nhận');
      const updated = await tx.deposit.findUniqueOrThrow({ where: { id } });
      const txn = await tx.transaction.findUniqueOrThrow({ where: { id: dep.transactionId } });
      if (['COMPLETED', 'CANCELLED', 'REFUNDED'].includes(txn.status)) {
        throw new ConflictException('Không thể xác nhận đặt cọc cho giao dịch đã đóng');
      }
      const newDeposit = BigInt(txn.depositAmount.toString()) + BigInt(dep.amount.toString());
      const { paid, remaining } = balanceAfterReceipt(txn, dep.amount.toString());
      const shouldDepositStatus = txn.status === 'DRAFT' || txn.status === 'DOCUMENT_REVIEW';
      const balance = await tx.transaction.updateMany({
        where: { id: txn.id, paidAmount: txn.paidAmount, depositAmount: txn.depositAmount, salePrice: txn.salePrice, status: txn.status },
        data: {
          depositAmount: newDeposit.toString(),
          paidAmount: paid.toString(),
          remainingAmount: remaining.toString(),
          ...(shouldDepositStatus ? { status: 'DEPOSITED' } : {}),
        },
      });
      if (balance.count !== 1) throw new ConflictException('Giao dịch vừa thay đổi. Hãy tải lại và thử lại.');
      if (shouldDepositStatus) {
        await tx.transactionHistory.create({ data: { transactionId: txn.id, fromStatus: txn.status, toStatus: 'DEPOSITED', note: 'Tự động chuyển sang Đã đặt cọc sau khi xác nhận khoản thu', changedById: principal.id } });
      }
      await tx.activityLog.create({ data: { userId: principal.id, action: 'deposit.verify', entity: 'deposit', entityId: id } });
      return updated;
    });
  }

  async createPayment(transactionId: string, input: PaymentInputDto, principal: Principal) {
    const txRow = await this.db.transaction.findUnique({ where: { id: transactionId } });
    if (!txRow) throw new NotFoundException('Không tìm thấy giao dịch');
    if (['COMPLETED', 'CANCELLED', 'REFUNDED'].includes(txRow.status)) {
      throw new BadRequestException('Không thể ghi nhận thanh toán cho giao dịch đã đóng');
    }
    balanceAfterReceipt(txRow, input.amount);
    return this.db.$transaction(async (tx) => {
      const pay = await tx.payment.create({
        data: { transactionId, amount: input.amount, method: input.method ?? 'BANK_TRANSFER', proofUrl: input.proofUrl, note: input.note, status: 'PENDING' },
      });
      await tx.activityLog.create({ data: { userId: principal.id, action: 'payment.create', entity: 'payment', entityId: pay.id, detail: { transactionId, amount: input.amount } } });
      return pay;
    });
  }

  async verifyPayment(id: string, principal: Principal) {
    const pay = await this.db.payment.findUnique({ where: { id } });
    if (!pay) throw new NotFoundException('Không tìm thấy thanh toán');
    if (pay.status === 'PAID') throw new BadRequestException('Thanh toán đã được xác nhận');
    return this.db.$transaction(async (tx) => {
      const claim = await tx.payment.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'PAID', verifiedById: principal.id, verifiedAt: new Date() } });
      if (claim.count !== 1) throw new ConflictException('Khoản thu không còn chờ xác nhận');
      const updated = await tx.payment.findUniqueOrThrow({ where: { id } });
      const txn = await tx.transaction.findUniqueOrThrow({ where: { id: pay.transactionId } });
      if (['COMPLETED', 'CANCELLED', 'REFUNDED'].includes(txn.status)) {
        throw new ConflictException('Không thể xác nhận thanh toán cho giao dịch đã đóng');
      }
      const { paid, remaining } = balanceAfterReceipt(txn, pay.amount.toString());
      const balance = await tx.transaction.updateMany({
        where: { id: txn.id, paidAmount: txn.paidAmount, salePrice: txn.salePrice, status: txn.status },
        data: { paidAmount: paid.toString(), remainingAmount: remaining.toString() },
      });
      if (balance.count !== 1) throw new ConflictException('Giao dịch vừa thay đổi. Hãy tải lại và thử lại.');
      await tx.activityLog.create({ data: { userId: principal.id, action: 'payment.verify', entity: 'payment', entityId: id } });
      return updated;
    });
  }

  async createRefund(transactionId: string, input: RefundInputDto, principal: Principal) {
    const reqAmount = BigInt(input.amount);
    if (reqAmount <= 0n) throw new BadRequestException('Số tiền hoàn phải lớn hơn 0');
    return this.db.$transaction(async (tx) => {
      const txn = await tx.transaction.findUnique({ where: { id: transactionId }, include: { refunds: true } });
      if (!txn) throw new NotFoundException('Không tìm thấy giao dịch');
      const existingRefunds = txn.refunds.reduce((sum, r) => sum + (r.status !== 'CANCELLED' ? BigInt(r.amount.toString()) : 0n), 0n);
      if (existingRefunds + reqAmount > BigInt(txn.paidAmount.toString())) {
        throw new BadRequestException('Tổng số tiền hoàn vượt quá số tiền khách hàng đã thanh toán');
      }
      const ref = await tx.refund.create({ data: { transactionId, amount: input.amount, reason: input.reason } });
      await tx.activityLog.create({ data: { userId: principal.id, action: 'refund.create', entity: 'refund', entityId: ref.id } });
      return ref;
    }, { isolationLevel: 'Serializable' }).catch(error => {
      if ((error as {code?: string}).code === 'P2034') throw new ConflictException('Giao dịch vừa thay đổi. Vui lòng tải lại và thử lại.');
      throw error;
    });
  }

  async processRefund(id: string, principal: Principal) {
    const result = await this.db.$transaction(async (tx) => {
      const ref = await tx.refund.findUnique({ where: { id }, include: { transaction: { include: { plate: true } } } });
      if (!ref) throw new NotFoundException('Không tìm thấy yêu cầu hoàn tiền');
      if (ref.status !== 'PENDING') throw new BadRequestException('Yêu cầu hoàn tiền đã được xử lý trước đó');
      const txn = ref.transaction;
      const balance = await tx.transaction.updateMany({
        where: { id: txn.id, status: txn.status, updatedAt: txn.updatedAt, paidAmount: txn.paidAmount },
        data: { status: 'REFUNDED' },
      });
      if (balance.count !== 1) throw new ConflictException('Giao dịch vừa thay đổi. Vui lòng tải lại và thử lại.');
      const { _sum } = await tx.refund.aggregate({
        where: { transactionId: txn.id, status: 'PROCESSED' }, _sum: { amount: true },
      });
      if (BigInt(_sum.amount?.toString() ?? '0') + BigInt(ref.amount.toString()) > BigInt(txn.paidAmount.toString())) {
        throw new BadRequestException('Tổng số tiền hoàn vượt quá số tiền đã thanh toán');
      }
      const claim = await tx.refund.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'PROCESSED', processedById: principal.id, processedAt: new Date() } });
      if (claim.count !== 1) throw new BadRequestException('Yêu cầu hoàn tiền đã được xử lý đồng thời');
      const updated = await tx.refund.findUniqueOrThrow({ where: { id } });
      if (txn.status !== 'REFUNDED') await tx.transactionHistory.create({ data: { transactionId: txn.id, fromStatus: txn.status, toStatus: 'REFUNDED', note: `Hoàn tiền: ${ref.reason}`, changedById: principal.id } });
      const heldByTransaction = ['DRAFT', 'DOCUMENT_REVIEW', 'DEPOSITED', 'IN_PROGRESS'].includes(txn.status);
      if (heldByTransaction && (txn.plate.status === 'RESERVED' || txn.plate.status === 'TRANSACTING')) {
        await tx.licensePlate.update({ where: { id: txn.plateId }, data: { status: 'AVAILABLE', published: txn.wasPublished } });
        await tx.plateStatusHistory.create({ data: { plateId: txn.plateId, fromStatus: txn.plate.status, toStatus: 'AVAILABLE', note: `Mở lại kho sau hoàn tiền ${txn.reference}`, changedById: principal.id } });
        await syncListingsAfterInventoryChange(tx, txn.plateId, `Hoàn tiền giao dịch ${txn.reference}: mở lại khả dụng`, principal.id, { status: 'AVAILABLE' });
      }
      await tx.activityLog.create({ data: { userId: principal.id, action: 'refund.process', entity: 'refund', entityId: id } });
      return updated;
    }, { isolationLevel: 'ReadCommitted' });
    await this.cache.invalidateCatalog();
    return result;
  }

  provinces() {
    return this.db.province.findMany({ include: { codes: { orderBy: { code: 'asc' } } }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
  }
  saveProvince(id: string | undefined, input: ProvinceDto) {
    return id ? this.db.province.update({ where: { id }, data: input }) : this.db.province.create({ data: input });
  }
  addProvinceCode(provinceId: string, input: ProvinceCodeDto) {
    return this.db.provinceCode.create({ data: { provinceId, code: input.code.toUpperCase(), isHistorical: input.isHistorical ?? false, note: input.note } });
  }
  deleteProvinceCode(id: string) {
    return this.db.provinceCode.delete({ where: { id } });
  }

  classificationRules() {
    return this.db.plateClassificationRule.findMany({ orderBy: { priority: 'desc' } });
  }
  saveClassificationRule(id: string | undefined, input: RuleDto) {
    return id ? this.db.plateClassificationRule.update({ where: { id }, data: input }) : this.db.plateClassificationRule.create({ data: input });
  }
  deleteClassificationRule(id: string) {
    return this.db.plateClassificationRule.delete({ where: { id } });
  }

  fengShuiRules() {
    return this.db.fengShuiRule.findMany({ orderBy: [{ category: 'asc' }, { key: 'asc' }] });
  }
  saveFengShuiRule(id: string | undefined, input: FengShuiRuleDto) {
    return id ? this.db.fengShuiRule.update({ where: { id }, data: input }) : this.db.fengShuiRule.create({ data: input });
  }
  deleteFengShuiRule(id: string) {
    return this.db.fengShuiRule.delete({ where: { id } });
  }

  branches() {
    return this.db.branch.findMany({ orderBy: { sortOrder: 'asc' } });
  }
  saveBranch(id: string | undefined, input: BranchDto) {
    return id ? this.db.branch.update({ where: { id }, data: input }) : this.db.branch.create({ data: input });
  }
  deleteBranch(id: string) {
    return this.db.branch.delete({ where: { id } });
  }

  menus() {
    return this.db.menu.findMany({ orderBy: { sortOrder: 'asc' } });
  }
  saveMenu(id: string | undefined, input: MenuDto) {
    return id ? this.db.menu.update({ where: { id }, data: input }) : this.db.menu.create({ data: input });
  }
  deleteMenu(id: string) {
    return this.db.menu.delete({ where: { id } });
  }

  sections() {
    return this.db.homepageSection.findMany({ orderBy: { sortOrder: 'asc' } });
  }
  updateSection(id: string, input: SectionDto) {
    return this.db.homepageSection.update({ where: { id }, data: input });
  }

  async getSettings() {
    const rows = await this.db.setting.findMany();
    return Object.fromEntries(rows.map((r) => [r.key, r.key.toLowerCase().includes('secret') || r.key.toLowerCase().includes('password') ? '******' : r.value]));
  }
  async saveSettings(entries: Record<string, unknown>, principal: Principal) {
    if ('floatingContactEnabled' in entries && entries.floatingContactEnabled !== 'true' && entries.floatingContactEnabled !== 'false') {
      throw new BadRequestException('Vui lòng chọn bật hoặc tắt cụm liên hệ nổi.');
    }
    if ('facebook' in entries) {
      const facebook = typeof entries.facebook === 'string' ? entries.facebook.trim() : null;
      if (facebook === null || (facebook && !/^https:\/\/(?:[a-z0-9-]+\.)*(?:facebook\.com|messenger\.com|m\.me)\/\S+$/i.test(facebook))) {
        throw new BadRequestException('Vui lòng nhập liên kết Facebook hoặc Messenger hợp lệ, ví dụ https://m.me/tenpage.');
      }
      entries = { ...entries, facebook };
    }
    if ('tiktok' in entries) {
      const tiktok = typeof entries.tiktok === 'string' ? entries.tiktok.trim() : null;
      if (tiktok === null || (tiktok && !/^https:\/\/(?:[a-z0-9-]+\.)*tiktok\.com\/\S+$/i.test(tiktok))) {
        throw new BadRequestException('Vui lòng nhập liên kết TikTok hợp lệ, ví dụ https://www.tiktok.com/@tenkenh.');
      }
      entries = { ...entries, tiktok };
    }
    if ('homePlateShelves' in entries) {
      const rows = entries.homePlateShelves;
      const filters = ['all', 'province', 'vip', 'car', 'motorbike', 'category'];
      if (!Array.isArray(rows) || rows.some(row =>
        !row || typeof row.title !== 'string' || !row.title.trim() || row.title.length > 160 ||
        !filters.includes(row.filter) || typeof row.value !== 'string' || row.value.length > 80 ||
        (row.id !== undefined && (typeof row.id !== 'string' || !row.id.trim() || row.id.length > 80)) ||
        (row.columns !== undefined && (!Number.isInteger(row.columns) || row.columns < 1 || row.columns > 6)) ||
        (row.backgroundColor !== undefined && (typeof row.backgroundColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(row.backgroundColor))) ||
        (row.backgroundDirection !== undefined &&
          (row.backgroundColor === undefined ||
            !['left-to-right', 'right-to-left', 'top-to-bottom', 'bottom-to-top'].includes(row.backgroundDirection))) ||
        (['province', 'category'].includes(row.filter) && !row.value.trim())
      )) throw new BadRequestException('Cấu hình khối biển số không hợp lệ.');
    }
    if ('homeNewsConfig' in entries) {
      const cfg = entries.homeNewsConfig as Record<string, unknown> | null;
      const layouts = ['spotlight', 'grid', 'compact'];
      const filters = ['latest', 'featured', 'category'];
      if (
        !cfg ||
        typeof cfg !== 'object' ||
        typeof cfg.enabled !== 'boolean' ||
        typeof cfg.heading !== 'string' ||
        !cfg.heading.trim() ||
        cfg.heading.length > 160 ||
        typeof cfg.limit !== 'number' ||
        !Number.isInteger(cfg.limit) ||
        cfg.limit < 2 ||
        cfg.limit > 12 ||
        !layouts.includes(String(cfg.layout)) ||
        !filters.includes(String(cfg.filter)) ||
        (cfg.categorySlug !== undefined && (typeof cfg.categorySlug !== 'string' || cfg.categorySlug.length > 100))
      ) {
        throw new BadRequestException('Cấu hình khối Tin tức & Kiến thức không hợp lệ.');
      }
    }
    if ('homeFeaturedListingsConfig' in entries) {
      const cfg = entries.homeFeaturedListingsConfig as Record<string, unknown> | null;
      const sources = ['featured', 'views', 'newest'];
      if (
        !cfg ||
        typeof cfg !== 'object' ||
        typeof cfg.enabled !== 'boolean' ||
        typeof cfg.eyebrow !== 'string' ||
        !cfg.eyebrow.trim() ||
        cfg.eyebrow.length > 80 ||
        typeof cfg.heading !== 'string' ||
        !cfg.heading.trim() ||
        cfg.heading.length > 160 ||
        typeof cfg.limit !== 'number' ||
        !Number.isInteger(cfg.limit) ||
        cfg.limit < 2 ||
        cfg.limit > 12 ||
        !sources.includes(String(cfg.source))
      ) {
        throw new BadRequestException('Cấu hình khối Tin đăng nổi bật trên trang chủ không hợp lệ.');
      }
    }
    const changes = Object.entries(entries).filter(([, value]) => value !== '******');
    if (changes.length === 0) return { ok: true };
    await this.db.$transaction([
      ...changes.map(([key, value]) => this.db.setting.upsert({
        where: { key }, update: { value: value as never }, create: { key, value: value as never },
      })),
      this.db.activityLog.create({ data: { userId: principal.id, action: 'settings.update', entity: 'setting', detail: { keys: changes.map(([key]) => key) } } }),
    ]);
    await this.cache.invalidateCatalog();
    return { ok: true };
  }

  private async notificationScope(userId: string) {
    const roles = await this.db.userRole.findMany({
      where: { userId, role: { slug: { not: 'customer' } } },
      select: { role: { select: { slug: true, rolePermissions: {
        where: { permission: { key: 'notifications.read' } }, select: { roleId: true },
      } } } },
    });
    if (!roles.length) throw new ForbiddenException();
    const canReadAll = roles.some(({ role }) => role.slug === 'super-admin' || role.rolePermissions.length > 0);
    return canReadAll ? { OR: [{ userId: null }, { userId }] } : { userId, type: 'CART_REQUEST' };
  }

  async notifications(userId: string) {
    const notices = await this.db.notification.findMany({
      where: await this.notificationScope(userId),
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    const batchesByNotice = new Map<string, string>();
    for (const notice of notices) {
      if (notice.type !== 'CART_REQUEST' || notice.read) continue;
      const batch = notice.title.match(/\((REQ-[A-F0-9]{8})\)$/)?.[1];
      if (batch) batchesByNotice.set(notice.id, batch);
    }
    const batches = [...new Set(batchesByNotice.values())];
    if (!batches.length) return notices;

    const requests = await this.db.consultationRequest.findMany({
      where: {
        source: { in: ['CART_HOLD_REQUEST', 'CART_CONSULTATION'] },
        OR: batches.map(batch => ({ message: { startsWith: `[${batch}] ` } })),
      },
      select: { message: true, status: true },
    });
    const handledBatches = new Set<string>();
    const pendingBatches = new Set<string>();
    for (const request of requests) {
      const batch = request.message?.match(/^\[(REQ-[A-F0-9]{8})\] /)?.[1];
      if (!batch) continue;
      if (['CONTACTED', 'CLOSED', 'SPAM'].includes(request.status)) handledBatches.add(batch);
      else pendingBatches.add(batch);
    }

    return notices.map(notice => {
      const batch = batchesByNotice.get(notice.id);
      return batch && handledBatches.has(batch) && !pendingBatches.has(batch) ? { ...notice, read: true } : notice;
    });
  }
  async markNotificationRead(id: string, userId: string) {
    try {
      return await this.db.notification.update({
        where: { id, ...await this.notificationScope(userId) }, data: { read: true },
      });
    } catch (error) {
      if ((error as {code?: string}).code === 'P2025') throw new NotFoundException('Không tìm thấy thông báo');
      throw error;
    }
  }
  async markAllNotificationsRead(userId: string) {
    return this.db.notification.updateMany({ where: { ...await this.notificationScope(userId), read: false }, data: { read: true } });
  }

  async activityLogs(q?: string, page = 1, limit = 30) {
    const where = q ? { OR: [{ action: { contains: q } }, { entity: { contains: q } }] } : {};
    const [items, total] = await this.db.$transaction([
      this.db.activityLog.findMany({
        where,
        include: { user: { select: { email: true, fullName: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.db.activityLog.count({ where }),
    ]);
    return { items, total, page, pages: Math.ceil(total / limit) };
  }

  customerNotes(customerId: string) {
    return this.db.customerNote.findMany({ where: { customerId }, orderBy: { createdAt: 'desc' } });
  }
  addCustomerNote(customerId: string, input: CustomerNoteDto, principal: Principal) {
    return this.db.customerNote.create({
      data: { customerId, authorId: principal.id, content: input.content, remindAt: input.remindAt ? new Date(input.remindAt) : null },
    });
  }
  addCustomerTag(customerId: string, tag: string) {
    return this.db.customerTag.upsert({ where: { customerId_tag: { customerId, tag } }, update: {}, create: { customerId, tag } });
  }
  removeCustomerTag(customerId: string, tag: string) {
    return this.db.customerTag.deleteMany({ where: { customerId, tag } });
  }
}

@Controller('admin')
@UseGuards(AccessGuard, PermissionGuard)
export class AdminOpsController {
  constructor(private ops: AdminOpsService) {}

  @Post('transactions/:id/deposits') @RequirePermissions('payments.manage')
  createDeposit(@Param('id') id: string, @Body() body: PaymentInputDto, @CurrentPrincipal() p: Principal) { return this.ops.createDeposit(id, body, p); }
  @Patch('deposits/:id/verify') @RequirePermissions('payments.manage')
  verifyDeposit(@Param('id') id: string, @CurrentPrincipal() p: Principal) { return this.ops.verifyDeposit(id, p); }

  @Post('transactions/:id/payments') @RequirePermissions('payments.manage')
  createPayment(@Param('id') id: string, @Body() body: PaymentInputDto, @CurrentPrincipal() p: Principal) { return this.ops.createPayment(id, body, p); }
  @Patch('payments/:id/verify') @RequirePermissions('payments.manage')
  verifyPayment(@Param('id') id: string, @CurrentPrincipal() p: Principal) { return this.ops.verifyPayment(id, p); }

  @Post('transactions/:id/refunds') @RequirePermissions('payments.manage')
  createRefund(@Param('id') id: string, @Body() body: RefundInputDto, @CurrentPrincipal() p: Principal) { return this.ops.createRefund(id, body, p); }
  @Patch('refunds/:id/process') @RequirePermissions('payments.manage')
  processRefund(@Param('id') id: string, @CurrentPrincipal() p: Principal) { return this.ops.processRefund(id, p); }

  @Get('provinces') @RequirePermissions('plates.read') provinces() { return this.ops.provinces(); }
  @Post('provinces') @RequirePermissions('settings.manage') createProvince(@Body() body: ProvinceDto) { return this.ops.saveProvince(undefined, body); }
  @Patch('provinces/:id') @RequirePermissions('settings.manage') updateProvince(@Param('id') id: string, @Body() body: ProvinceDto) { return this.ops.saveProvince(id, body); }
  @Post('provinces/:id/codes') @RequirePermissions('settings.manage') addCode(@Param('id') id: string, @Body() body: ProvinceCodeDto) { return this.ops.addProvinceCode(id, body); }
  @Delete('province-codes/:id') @RequirePermissions('settings.manage') delCode(@Param('id') id: string) { return this.ops.deleteProvinceCode(id); }

  @Get('classification-rules') @RequirePermissions('categories.read') rules() { return this.ops.classificationRules(); }
  @Post('classification-rules') @RequirePermissions('categories.create') createRule(@Body() body: RuleDto) { return this.ops.saveClassificationRule(undefined, body); }
  @Patch('classification-rules/:id') @RequirePermissions('categories.update') updateRule(@Param('id') id: string, @Body() body: RuleDto) { return this.ops.saveClassificationRule(id, body); }
  @Delete('classification-rules/:id') @RequirePermissions('categories.delete') deleteRule(@Param('id') id: string) { return this.ops.deleteClassificationRule(id); }

  @Get('feng-shui-rules') @RequirePermissions('settings.manage') fsRules() { return this.ops.fengShuiRules(); }
  @Post('feng-shui-rules') @RequirePermissions('settings.manage') createFsRule(@Body() body: FengShuiRuleDto) { return this.ops.saveFengShuiRule(undefined, body); }
  @Patch('feng-shui-rules/:id') @RequirePermissions('settings.manage') updateFsRule(@Param('id') id: string, @Body() body: FengShuiRuleDto) { return this.ops.saveFengShuiRule(id, body); }
  @Delete('feng-shui-rules/:id') @RequirePermissions('settings.manage') deleteFsRule(@Param('id') id: string) { return this.ops.deleteFengShuiRule(id); }

  @Get('branches') @RequirePermissions('branches.manage') branches() { return this.ops.branches(); }
  @Post('branches') @RequirePermissions('branches.manage') createBranch(@Body() body: BranchDto) { return this.ops.saveBranch(undefined, body); }
  @Patch('branches/:id') @RequirePermissions('branches.manage') updateBranch(@Param('id') id: string, @Body() body: BranchDto) { return this.ops.saveBranch(id, body); }
  @Delete('branches/:id') @RequirePermissions('branches.manage') deleteBranch(@Param('id') id: string) { return this.ops.deleteBranch(id); }

  @Get('menus') @RequirePermissions('settings.manage') menus() { return this.ops.menus(); }
  @Post('menus') @RequirePermissions('settings.manage') createMenu(@Body() body: MenuDto) { return this.ops.saveMenu(undefined, body); }
  @Patch('menus/:id') @RequirePermissions('settings.manage') updateMenu(@Param('id') id: string, @Body() body: MenuDto) { return this.ops.saveMenu(id, body); }
  @Delete('menus/:id') @RequirePermissions('settings.manage') deleteMenu(@Param('id') id: string) { return this.ops.deleteMenu(id); }

  @Get('homepage-sections') @RequirePermissions('settings.manage') sections() { return this.ops.sections(); }
  @Patch('homepage-sections/:id') @RequirePermissions('settings.manage') updateSection(@Param('id') id: string, @Body() body: SectionDto) { return this.ops.updateSection(id, body); }

  @Get('settings') @RequirePermissions('settings.manage') settings() { return this.ops.getSettings(); }
  @Put('settings') @RequirePermissions('settings.manage') saveSettings(@Body() body: SettingsDto, @CurrentPrincipal() p: Principal) { return this.ops.saveSettings(body.entries, p); }

  @Get('notifications') notifications(@CurrentPrincipal() p: Principal) { return this.ops.notifications(p.id); }
  @Patch('notifications/:id/read') markRead(@Param('id') id: string, @CurrentPrincipal() p: Principal) { return this.ops.markNotificationRead(id, p.id); }
  @Post('notifications/read-all') markAllRead(@CurrentPrincipal() p: Principal) { return this.ops.markAllNotificationsRead(p.id); }

  @Get('activity-logs') @RequirePermissions('dashboard.read') activityLogs(@Query('q') q?: string, @Query('page') page = '1') { return this.ops.activityLogs(q, Math.max(1, Number(page) || 1)); }

  @Get('customers/:id/notes') @RequirePermissions('customers.read') customerNotes(@Param('id') id: string) { return this.ops.customerNotes(id); }
  @Post('customers/:id/notes') @RequirePermissions('customers.manage') addCustomerNote(@Param('id') id: string, @Body() body: CustomerNoteDto, @CurrentPrincipal() p: Principal) { return this.ops.addCustomerNote(id, body, p); }
  @Post('customers/:id/tags') @RequirePermissions('customers.manage') addCustomerTag(@Param('id') id: string, @Body() body: CustomerTagDto) { return this.ops.addCustomerTag(id, body.tag); }
  @Delete('customers/:id/tags/:tag') @RequirePermissions('customers.manage') removeCustomerTag(@Param('id') id: string, @Param('tag') tag: string) { return this.ops.removeCustomerTag(id, tag); }
}
