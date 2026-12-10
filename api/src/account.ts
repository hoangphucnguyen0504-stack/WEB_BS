import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, NotFoundException, Param, Post, Put, UseGuards } from '@nestjs/common';
import { IsArray, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { PrismaService } from './prisma';
import { AccessGuard, CurrentPrincipal, Principal } from './auth';

class UpdateProfileDto {
  @IsString() @Length(2, 120, { message: 'Họ và tên phải từ 2 đến 120 ký tự.' }) fullName!: string;
  @IsOptional() @IsString() @Matches(/^[0-9]{10}$/, { message: 'Vui lòng nhập đúng 10 chữ số, ví dụ 0912345678.' }) phone?: string;
}

class SyncFavoritesDto {
  @IsArray() @IsString({ each: true }) slugs!: string[];
}

class SearchHistoryDto {
  @IsString() @Length(1, 120) query!: string;
}

class SubmitCustomerPaymentDto {
  @IsIn(['DEPOSIT', 'PAYMENT']) kind!: 'DEPOSIT' | 'PAYMENT';
  @IsString() @Matches(/^\d{1,15}$/) amount!: string;
  @IsOptional() @IsIn(['BANK_TRANSFER', 'CASH', 'CARD']) method?: string;
  @IsOptional() @IsString() @Matches(/^(\/|https:\/\/)/) proofUrl?: string;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}

@Injectable()
export class AccountService {
  constructor(private db: PrismaService) {}

  favorites(userId: string) {
    return this.db.favorite.findMany({
      where: { userId, plate: { published: true, status: 'AVAILABLE', deletedAt: null } },
      include: { plate: { include: { categories: { include: { category: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addFavorite(userId: string, slug: string) {
    const plate = await this.db.licensePlate.findFirst({ where: { slug, published: true, status: 'AVAILABLE', deletedAt: null }, select: { id: true } });
    if (!plate) throw new NotFoundException('Biển số không tồn tại hoặc không còn được công khai');
    return this.db.favorite.upsert({ where: { userId_plateId: { userId, plateId: plate.id } }, update: {}, create: { userId, plateId: plate.id } });
  }

  async syncFavorites(userId: string, slugs: string[]) {
    const plates = await this.db.licensePlate.findMany({
      where: { slug: { in: slugs.slice(0, 50) }, published: true, status: 'AVAILABLE', deletedAt: null },
      select: { id: true },
    });
    for (const p of plates) {
      await this.db.favorite.upsert({ where: { userId_plateId: { userId, plateId: p.id } }, update: {}, create: { userId, plateId: p.id } });
    }
    return this.favorites(userId);
  }

  async removeFavorite(userId: string, slug: string) {
    const plate = await this.db.licensePlate.findFirst({ where: { slug }, select: { id: true } });
    if (plate) await this.db.favorite.deleteMany({ where: { userId, plateId: plate.id } });
    return { ok: true };
  }

  history(userId: string) {
    return this.db.plateView.findMany({
      where: { userId, plate: { deletedAt: null } },
      include: { plate: { select: { slug: true, number: true, province: true, price: true, status: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async recordView(userId: string, slug: string) {
    const plate = await this.db.licensePlate.findFirst({ where: { slug, published: true, status: 'AVAILABLE', deletedAt: null }, select: { id: true } });
    if (!plate) throw new NotFoundException('Biển số không còn công khai');
    await this.db.$transaction([
      this.db.plateView.create({ data: { plateId: plate.id, userId } }),
      this.db.licensePlate.update({ where: { id: plate.id }, data: { views: { increment: 1 } } }),
    ]);
    return { ok: true };
  }

  async updateProfile(userId: string, input: UpdateProfileDto) {
    const { phone } = input;
    const fullName = input.fullName.trim();
    if (fullName.length < 2) throw new BadRequestException('Vui lòng nhập họ và tên.');
    try {
      return await this.db.$transaction(async (tx) => {
        const user = await tx.user.update({
          where: { id: userId },
          data: { fullName, ...(phone ? { phone } : {}) },
          select: { id: true, email: true, fullName: true, phone: true },
        });
        await tx.customer.updateMany({ where: { userId }, data: { name: fullName, ...(phone ? { phone } : {}) } });
        return user;
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Số điện thoại đã được sử dụng');
      throw error;
    }
  }

  async consultations(userId: string) {
    const customer = await this.db.customer.findUnique({ where: { userId }, select: { id: true } });
    if (!customer) return [];
    return this.db.consultationRequest.findMany({
      where: { customerId: customer.id },
      include: {
        transactions: {
          where: { customerId: customer.id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: { reference: true, status: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async transactions(userId: string) {
    const customer = await this.db.customer.findUnique({ where: { userId }, select: { id: true } });
    if (!customer) return [];
    return this.db.transaction.findMany({
      where: { customerId: customer.id },
      include: {
        plate: { select: { number: true, slug: true, province: true } },
        payments: { select: { id: true, amount: true, method: true, status: true, proofUrl: true, createdAt: true } },
        deposits: { select: { id: true, amount: true, method: true, status: true, proofUrl: true, createdAt: true } },
        refunds: { select: { id: true, amount: true, status: true, reason: true, createdAt: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async submitCustomerPayment(userId: string, transactionId: string, input: SubmitCustomerPaymentDto) {
    const customer = await this.db.customer.findUnique({ where: { userId }, select: { id: true, name: true, phone: true } });
    if (!customer) throw new NotFoundException('Không tìm thấy hồ sơ khách hàng');
    const txRow = await this.db.transaction.findFirst({
      where: { id: transactionId, customerId: customer.id },
      include: { plate: { select: { number: true } } },
    });
    if (!txRow) throw new NotFoundException('Không tìm thấy giao dịch thuộc tài khoản của bạn');
    if (!txRow.legalVerified) {
      throw new BadRequestException('Hồ sơ pháp lý chưa được xác minh; chưa đủ điều kiện đặt cọc hoặc thanh toán');
    }
    if (['COMPLETED', 'CANCELLED', 'REFUNDED'].includes(txRow.status)) {
      throw new BadRequestException('Giao dịch đã kết thúc, không thể khai báo khoản thu mới');
    }
    if (BigInt(input.amount) <= 0n) {
      throw new BadRequestException('Số tiền phải lớn hơn 0');
    }

    return this.db.$transaction(async (tx) => {
      const record =
        input.kind === 'DEPOSIT'
          ? await tx.deposit.create({
              data: {
                transactionId,
                amount: input.amount,
                method: input.method ?? 'BANK_TRANSFER',
                proofUrl: input.proofUrl,
                note: input.note,
                status: 'PENDING',
              },
            })
          : await tx.payment.create({
              data: {
                transactionId,
                amount: input.amount,
                method: input.method ?? 'BANK_TRANSFER',
                proofUrl: input.proofUrl,
                note: input.note,
                status: 'PENDING',
              },
            });

      await tx.notification.create({
        data: {
          type: 'PAYMENT_PROOF',
          title: `Khách báo ${input.kind === 'DEPOSIT' ? 'đặt cọc' : 'thanh toán'} (${txRow.reference})`,
          message: `${customer.name} (${customer.phone}) khai báo ${Number(input.amount).toLocaleString('vi-VN')} ₫ cho biển ${txRow.plate.number} (chờ xác nhận).`,
          linkUrl: '/admin',
        },
      });
      await tx.activityLog.create({
        data: {
          userId,
          action: input.kind === 'DEPOSIT' ? 'customer.deposit_submit' : 'customer.payment_submit',
          entity: input.kind === 'DEPOSIT' ? 'deposit' : 'payment',
          entityId: record.id,
          detail: { transactionId, amount: input.amount },
        },
      });
      return record;
    });
  }

  searchHistory(userId: string) {
    return this.db.searchHistory.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 });
  }

  recordSearch(userId: string, query: string) {
    return this.db.searchHistory.create({ data: { userId, query: query.trim() } });
  }
}

@Controller('account')
@UseGuards(AccessGuard)
export class AccountController {
  constructor(private service: AccountService) {}
  @Get('favorites') favorites(@CurrentPrincipal() user: Principal) { return this.service.favorites(user.id); }
  @Post('favorites/sync') syncFavorites(@CurrentPrincipal() user: Principal, @Body() body: SyncFavoritesDto) { return this.service.syncFavorites(user.id, body.slugs); }
  @Post('favorites/:slug') addFavorite(@CurrentPrincipal() user: Principal, @Param('slug') slug: string) { return this.service.addFavorite(user.id, slug); }
  @Delete('favorites/:slug') removeFavorite(@CurrentPrincipal() user: Principal, @Param('slug') slug: string) { return this.service.removeFavorite(user.id, slug); }
  @Get('history') history(@CurrentPrincipal() user: Principal) { return this.service.history(user.id); }
  @Post('history/:slug') recordView(@CurrentPrincipal() user: Principal, @Param('slug') slug: string) { return this.service.recordView(user.id, slug); }
  @Put('profile') updateProfile(@CurrentPrincipal() user: Principal, @Body() body: UpdateProfileDto) { return this.service.updateProfile(user.id, body); }
  @Get('consultations') consultations(@CurrentPrincipal() user: Principal) { return this.service.consultations(user.id); }
  @Get('transactions') transactions(@CurrentPrincipal() user: Principal) { return this.service.transactions(user.id); }
  @Post('transactions/:id/submit-payment')
  submitPayment(@CurrentPrincipal() user: Principal, @Param('id') id: string, @Body() body: SubmitCustomerPaymentDto) {
    return this.service.submitCustomerPayment(user.id, id, body);
  }
  @Get('search-history') searchHistory(@CurrentPrincipal() user: Principal) { return this.service.searchHistory(user.id); }
  @Post('search-history') recordSearch(@CurrentPrincipal() user: Principal, @Body() body: SearchHistoryDto) { return this.service.recordSearch(user.id, body.query); }
}
