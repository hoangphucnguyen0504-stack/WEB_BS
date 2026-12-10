import { BadRequestException, Body, Controller, Injectable, Post, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { PrismaService } from './prisma';
import { RateLimit, RateLimitGuard } from './rate-limit';

class CreateConsultation {
  @IsString() @Length(2, 120) name!: string;
  @IsString()
  @Matches(/^[0-9]{10}$/, { message: 'Vui lòng nhập đúng 10 chữ số, ví dụ 0912345678.' })
  phone!: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @Length(0, 80) province?: string;
  @IsOptional() @IsString() @Length(0, 24) vehicleType?: string;
  @IsOptional() @IsString() @Length(0, 32) plateNumber?: string;
  @IsOptional() @IsString() @Length(0, 80) budgetRange?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1940) @Max(2030) birthYear?: number;
  @IsOptional() @IsString() @Length(0, 40) contactMethod?: string;
  @IsOptional() @IsString() @Length(0, 2000) message?: string;
  @IsOptional() @IsString() plateId?: string;
  @IsOptional() @IsString() @Length(0, 32) source?: string;
  @IsString() @Length(1, 4096) captchaToken!: string;
}

export async function verifyTurnstileToken(captchaToken: string | undefined, requireInDev = true) {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    if (!requireInDev && process.env.NODE_ENV !== 'production') return;
    throw new ServiceUnavailableException('Biểu mẫu chưa được cấu hình xác minh CAPTCHA');
  }
  if (!captchaToken) {
    throw new BadRequestException('Vui lòng hoàn thành bước xác minh CAPTCHA');
  }
  let result: { success?: boolean; hostname?: string };
  try {
    const verify = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: captchaToken }),
      signal: AbortSignal.timeout(5000),
    });
    if (!verify.ok) throw new Error('CAPTCHA provider unavailable');
    result = (await verify.json()) as { success?: boolean; hostname?: string };
  } catch {
    throw new ServiceUnavailableException('Dịch vụ xác minh CAPTCHA hiện không khả dụng');
  }
  const allowedHosts = (process.env.WEB_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => new URL(origin).hostname);
  if (result.success !== true || !result.hostname || !allowedHosts.includes(result.hostname)) {
    throw new BadRequestException('Không xác minh được CAPTCHA. Vui lòng thử lại.');
  }
}

@Injectable()
export class ConsultationsService {
  constructor(private db: PrismaService) {}

  async create(input: CreateConsultation) {
    await verifyTurnstileToken(input.captchaToken, true);

    const phone = input.phone.replace(/\s+/g, '');
    const cleanNum = input.plateNumber?.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
    return this.db.$transaction(async (tx) => {
      const matchedPlate = input.plateId
        ? await tx.licensePlate.findFirst({ where: { id: input.plateId, deletedAt: null }, select: { id: true, number: true } })
        : cleanNum && cleanNum.length >= 4
          ? await tx.licensePlate.findFirst({ where: { normalizedNumber: cleanNum, deletedAt: null }, select: { id: true, number: true } })
          : null;
      const customer = await tx.customer.upsert({
        where: { phone },
        update: { name: input.name.trim(), ...(input.email ? { email: input.email } : {}), ...(input.province ? { province: input.province } : {}) },
        create: { name: input.name.trim(), phone, email: input.email, province: input.province, budget: input.budgetRange, source: 'WEBSITE' },
      });
      const created = await tx.consultationRequest.create({
        data: {
          name: input.name.trim(),
          phone,
          email: input.email,
          province: input.province,
          vehicleType: input.vehicleType,
          plateNumber: matchedPlate?.number ?? input.plateNumber,
          plateId: matchedPlate?.id,
          source: input.source?.trim() || (matchedPlate ? 'LISTING_INQUIRY' : 'DIRECT'),
          budgetRange: input.budgetRange,
          birthYear: input.birthYear,
          contactMethod: input.contactMethod,
          message: input.message,
          customerId: customer.id,
          status: 'NEW',
        },
        select: { id: true, status: true, createdAt: true },
      });
      await tx.consultationHistory.create({
        data: { consultationId: created.id, toStatus: 'NEW', note: 'Khách hàng gửi yêu cầu từ website' },
      });
      await tx.notification.create({
        data: {
          type: 'CONSULTATION',
          title: 'Yêu cầu tư vấn mới',
          message: `${input.name.trim()} (${phone}) quan tâm ${input.plateNumber || 'tư vấn tìm biển'}`,
          linkUrl: '/admin',
        },
      });
      return created;
    });
  }
}

@Controller('consultations')
@UseGuards(RateLimitGuard)
export class ConsultationsController {
  constructor(private service: ConsultationsService) {}

  @Post()
  @RateLimit(5, 60000)
  create(@Body() input: CreateConsultation) {
    return this.service.create(input);
  }
}
