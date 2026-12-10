import { Body, ConflictException, Controller, createParamDecorator, ExecutionContext, Get, Injectable, UnauthorizedException, UseGuards, Post, Req, Res, SetMetadata, CanActivate, ForbiddenException, BadRequestException } from '@nestjs/common';
import { IsEmail, IsString, Length, Matches } from 'class-validator';
import { Request, Response } from 'express';
import { createHmac, randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import * as argon2 from 'argon2';
import { PrismaService } from './prisma';
import { RateLimit, RateLimitGuard } from './rate-limit';

export type Principal = { id: string; email: string; roles: string[] };
type SignedClaims = Principal & { sub: string; iss: string; aud: string; jti: string; type: 'access'; exp: number; iat: number };
type SessionRequest = Request & { principal?: Principal };
export const ACCESS_COOKIE = 'kbs_access';
export const REFRESH_COOKIE = 'kbs_refresh';
const COOKIE_PATH = '/api/auth';
const PERMISSIONS = 'required_permissions';
const JWT_ISSUER = 'kho-bien-so';
const JWT_AUDIENCE = 'kho-web';
const DEFAULT_ACCESS_TTL_SECONDS = 900;
const STAFF_SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const CUSTOMER_SESSION_TTL_MS = 30 * 86400000;

function isStaffSession(principal: Principal) {
  return principal.roles.some(role => role.length > 0 && role !== 'customer');
}

export function extractAccessToken(request: Pick<Request, 'headers' | 'cookies'>): string | undefined {
  const authHeader = request.headers?.authorization;
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
    const bearer = match?.[1]?.trim();
    if (bearer && bearer.toLowerCase() !== 'null' && bearer.toLowerCase() !== 'undefined') {
      return bearer;
    }
  }
  const cookieToken = request.cookies?.[ACCESS_COOKIE];
  if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
    return cookieToken.trim();
  }
  return undefined;
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @Length(1, 256) password!: string;
}
class RegisterDto {
  @IsEmail() email!: string;
  @IsString() @Length(2, 120) fullName!: string;
  @IsString() @Matches(/^[0-9+().\s-]{9,24}$/) phone!: string;
  @IsString() @Length(12, 256) password!: string;
}
class ChangePasswordDto {
  @IsString() @Length(1, 256) currentPassword!: string;
  @IsString() @Length(12, 256) newPassword!: string;
}
class ForgotPasswordDto {
  @IsEmail() email!: string;
}
class ResetPasswordDto {
  @IsString() @Length(16, 128) token!: string;
  @IsString() @Length(12, 256) newPassword!: string;
}
function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(private db: PrismaService) {}

  private get secret() {
    const key = process.env.JWT_SECRET?.trim() || process.env.AUTH_SECRET?.trim();
    if (!key || key.length < 32) throw new Error('JWT_SECRET/AUTH_SECRET must contain at least 32 characters');
    return key;
  }

  get accessTtlSeconds() {
    const raw = Number(process.env.JWT_ACCESS_TTL_SECONDS);
    if (Number.isFinite(raw) && raw >= 300 && raw <= 86400) return Math.floor(raw);
    return DEFAULT_ACCESS_TTL_SECONDS;
  }

  private sign(principal: Principal, refreshExpiresAt: Date) {
    const iat = Math.floor(Date.now() / 1000);
    const expiresIn = Math.min(this.accessTtlSeconds, Math.floor(refreshExpiresAt.getTime() / 1000) - iat);
    if (expiresIn <= 0) throw new UnauthorizedException('Phiên đăng nhập đã hết hạn');
    const claims: SignedClaims = {
      ...principal,
      sub: principal.id,
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      jti: randomUUID(),
      type: 'access',
      iat,
      exp: iat + expiresIn,
    };
    const head = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const input = `${head}.${body}`;
    return { access: `${input}.${createHmac('sha256', this.secret).update(input).digest('base64url')}`, expiresIn };
  }

  verify(token: string): Principal {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) throw new Error();
      const [head, body, signature] = parts;
      if (!head || !body || !signature) throw new Error();
      const header = JSON.parse(Buffer.from(head, 'base64url').toString()) as { alg?: string; typ?: string };
      if (header?.alg !== 'HS256' || header?.typ !== 'JWT') throw new Error();
      const input = `${head}.${body}`;
      const expected = createHmac('sha256', this.secret).update(input).digest();
      const actual = Buffer.from(signature, 'base64url');
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new Error();
      const claims = JSON.parse(Buffer.from(body, 'base64url').toString()) as Partial<SignedClaims>;
      const id = claims.id ?? claims.sub;
      if (
        !id ||
        typeof id !== 'string' ||
        typeof claims.email !== 'string' ||
        !Array.isArray(claims.roles) ||
        typeof claims.exp !== 'number' ||
        claims.exp <= Date.now() / 1000 ||
        claims.iss !== JWT_ISSUER ||
        claims.aud !== JWT_AUDIENCE ||
        claims.type !== 'access'
      ) {
        throw new Error();
      }
      return { id, email: claims.email, roles: claims.roles };
    } catch {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
    }
  }

  async login(input: LoginDto) {
    const user = await this.db.user.findUnique({ where: { email: input.email.toLowerCase() }, include: { roles: { include: { role: true } } } });
    if (!user || user.status !== 'ACTIVE' || !(await argon2.verify(user.passwordHash, input.password))) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }
    await this.db.activityLog.create({ data: { userId: user.id, action: 'auth.login', entity: 'user', entityId: user.id } });
    return this.issue({ id: user.id, email: user.email, roles: user.roles.map(({ role }) => role.slug) });
  }

  async register(input: RegisterDto) {
    const email = input.email.toLowerCase().trim();
    const phone = input.phone.replace(/\s+/g, '');
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const customerRole = await this.db.role.upsert({ where: { slug: 'customer' }, update: {}, create: { slug: 'customer', name: 'Khách hàng' } });
    let user: { id: string; email: string };
    try {
      user = await this.db.$transaction(async (tx) => {
        const created = await tx.user.create({ data: { email, phone, fullName: input.fullName.trim(), passwordHash, roles: { create: { roleId: customerRole.id } } }, select: { id: true, email: true } });
        await tx.customer.upsert({ where: { phone }, update: { email, userId: created.id, name: input.fullName.trim() }, create: { name: input.fullName.trim(), phone, email, userId: created.id } });
        return created;
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Email hoặc số điện thoại đã được đăng ký');
      throw error;
    }
    return this.issue({ ...user, roles: ['customer'] });
  }

  private async issue(principal: Principal) {
    const refresh = randomBytes(48).toString('base64url');
    const refreshExpiresAt = new Date(Date.now() + (isStaffSession(principal) ? STAFF_SESSION_TTL_MS : CUSTOMER_SESSION_TTL_MS));
    await this.db.refreshToken.create({ data: { userId: principal.id, tokenHash: digest(refresh), expiresAt: refreshExpiresAt } });
    return {
      ...this.sign(principal, refreshExpiresAt),
      refresh,
      refreshExpiresAt,
      user: { id: principal.id, email: principal.email, roles: principal.roles },
    };
  }

  async refresh(token: string) {
    const tokenHash = digest(token);
    const old = await this.db.refreshToken.findUnique({ where: { tokenHash }, include: { user: { include: { roles: { include: { role: true } } } } } });
    const now = new Date(Date.now());
    if (!old || old.revokedAt || old.expiresAt <= now || old.user.status !== 'ACTIVE') throw new UnauthorizedException('Phiên đăng nhập đã hết hạn');
    const principal = { id: old.user.id, email: old.user.email, roles: old.user.roles.map(({ role }) => role.slug) };
    const refreshExpiresAt = isStaffSession(principal)
      ? new Date(Math.min(old.expiresAt.getTime(), old.createdAt.getTime() + STAFF_SESSION_TTL_MS))
      : new Date(now.getTime() + CUSTOMER_SESSION_TTL_MS);
    if (refreshExpiresAt <= now) throw new UnauthorizedException('Phiên đăng nhập đã hết hạn');
    const next = randomBytes(48).toString('base64url');
    await this.db.$transaction(async (tx) => {
      const rotatedAt = new Date(Date.now());
      if (refreshExpiresAt <= rotatedAt) throw new UnauthorizedException('Phiên đăng nhập đã hết hạn');
      const revoked = await tx.refreshToken.updateMany({ where: { id: old.id, revokedAt: null, expiresAt: { gt: rotatedAt } }, data: { revokedAt: rotatedAt } });
      if (revoked.count !== 1) throw new UnauthorizedException('Phiên đăng nhập đã được sử dụng hoặc hết hạn');
      await tx.refreshToken.create({ data: { userId: old.userId, tokenHash: digest(next), expiresAt: refreshExpiresAt } });
    });
    return {
      ...this.sign(principal, refreshExpiresAt),
      refresh: next,
      refreshExpiresAt,
      user: { id: principal.id, email: principal.email, roles: principal.roles },
    };
  }

  async logout(token?: string) {
    if (token) await this.db.refreshToken.updateMany({ where: { tokenHash: digest(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async changePassword(userId: string, input: ChangePasswordDto) {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user || !(await argon2.verify(user.passwordHash, input.currentPassword))) {
      throw new BadRequestException('Mật khẩu hiện tại không chính xác');
    }
    const passwordHash = await argon2.hash(input.newPassword, { type: argon2.argon2id });
    await this.db.$transaction([
      this.db.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    return { ok: true };
  }

  async forgotPassword(email: string) {
    const user = await this.db.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (user && user.status === 'ACTIVE') {
      const raw = randomBytes(32).toString('hex');
      await this.db.user.update({
        where: { id: user.id },
        data: { resetTokenHash: digest(raw), resetTokenExpires: new Date(Date.now() + 3600000) },
      });
    }
    return { ok: true, message: 'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu sẽ được gửi qua SMTP khi được cấu hình.' };
  }

  async resetPassword(input: ResetPasswordDto) {
    const user = await this.db.user.findFirst({
      where: { resetTokenHash: digest(input.token), resetTokenExpires: { gt: new Date() }, status: 'ACTIVE' },
    });
    if (!user) throw new BadRequestException('Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn');
    const passwordHash = await argon2.hash(input.newPassword, { type: argon2.argon2id });
    await this.db.$transaction([
      this.db.user.update({ where: { id: user.id }, data: { passwordHash, resetTokenHash: null, resetTokenExpires: null } }),
      this.db.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    return { ok: true };
  }

  async me(id: string) {
    const user = await this.db.user.findUnique({
      where: { id, status: 'ACTIVE' },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        createdAt: true,
        customer: { select: { code: true, province: true } },
        roles: {
          select: {
            role: {
              select: {
                slug: true,
                name: true,
                rolePermissions: { select: { permission: { select: { key: true } } } },
              },
            },
          },
        },
      },
    });
    if (!user) throw new UnauthorizedException();
    const roles = user.roles.map(({ role }) => ({ slug: role.slug, name: role.name }));
    const permissions = [...new Set(user.roles.flatMap(({ role }) => role.rolePermissions.map((rp) => rp.permission.key)))];
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      createdAt: user.createdAt,
      customer: user.customer,
      roles,
      permissions,
    };
  }
}

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private auth: AuthService, private db: PrismaService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<SessionRequest>();
    const token = extractAccessToken(request);
    if (!token) throw new UnauthorizedException();
    const principal = this.auth.verify(token);
    const user = await this.db.user.findUnique({ where: { id: principal.id }, select: { status: true } });
    if (user?.status !== 'ACTIVE') throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa');
    request.principal = principal;
    return true;
  }
}

export const CurrentPrincipal = createParamDecorator((_data: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<SessionRequest>().principal);
export const RequirePermissions = (...keys: string[]) => SetMetadata(PERMISSIONS, keys);

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private db: PrismaService, private auth: AuthService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<SessionRequest>();
    const principal = request.principal;
    if (!principal) throw new UnauthorizedException();
    const handler = context.getHandler();
    const required = Reflect.getMetadata(PERMISSIONS, handler) as string[] | undefined;
    if (!required?.length) return true;
    const roleLinks = await this.db.userRole.findMany({
      where: { userId: principal.id },
      select: { roleId: true, role: { select: { slug: true } } },
    });
    const isSuperAdmin = roleLinks.some(({ role }) => role.slug === 'super-admin');
    if (isSuperAdmin) return true;
    const grants = await this.db.rolePermission.findMany({
      where: { roleId: { in: roleLinks.map(({ roleId }) => roleId) } },
      select: { permission: { select: { key: true } } },
    });
    const granted = new Set(grants.map(({ permission }) => permission.key));
    if (!required.every((permission) => granted.has(permission))) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này');
    }
    return true;
  }
}

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(private db: PrismaService) {}
  async canActivate(context: ExecutionContext) {
    const principal = context.switchToHttp().getRequest<SessionRequest>().principal;
    if (!principal) throw new UnauthorizedException();
    const role = await this.db.userRole.findFirst({ where: { userId: principal.id, role: { slug: 'super-admin' } }, select: { userId: true } });
    if (!role) throw new ForbiddenException('Chỉ Super Admin được quản lý vai trò và quyền');
    return true;
  }
}

@Controller('auth')
@UseGuards(RateLimitGuard)
export class AuthController {
  constructor(private auth: AuthService) {}
  private options(path = COOKIE_PATH) {
    return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const, path };
  }
  private send(res: Response, data: Awaited<ReturnType<AuthService['login']>>) {
    res.cookie(ACCESS_COOKIE, data.access, { ...this.options('/api'), sameSite: 'lax' as const, maxAge: data.expiresIn * 1000 });
    res.cookie(REFRESH_COOKIE, data.refresh, { ...this.options(), expires: data.refreshExpiresAt });
    return res.json({
      ...data.user,
      accessToken: data.access,
      tokenType: 'Bearer',
      expiresIn: data.expiresIn,
    });
  }
  @Post('login') @RateLimit(10, 60000) async login(@Body() body: LoginDto, @Res() res: Response) { return this.send(res, await this.auth.login(body)); }
  @Post('register') @RateLimit(3, 3600000) async register(@Body() body: RegisterDto, @Res() res: Response) { return this.send(res, await this.auth.register(body)); }
  @Post('refresh') @RateLimit(30, 60000) async refresh(@Req() req: Request, @Res() res: Response) { const token = req.cookies?.[REFRESH_COOKIE]; if (!token) throw new UnauthorizedException(); return this.send(res, await this.auth.refresh(token)); }
  @Post('logout') async logout(@Req() req: Request, @Res() res: Response) { await this.auth.logout(req.cookies?.[REFRESH_COOKIE]); res.clearCookie(ACCESS_COOKIE, { ...this.options('/api'), sameSite: 'lax' as const, maxAge: undefined }); res.clearCookie(REFRESH_COOKIE, { ...this.options(), maxAge: undefined }); return res.status(204).send(); }
  @Get('me') @UseGuards(AccessGuard) me(@Req() req: SessionRequest) { return this.auth.me(req.principal!.id); }
  @Post('change-password') @UseGuards(AccessGuard) changePassword(@CurrentPrincipal() user: Principal, @Body() body: ChangePasswordDto) { return this.auth.changePassword(user.id, body); }
  @Post('forgot-password') @RateLimit(3, 300000) forgotPassword(@Body() body: ForgotPasswordDto) { return this.auth.forgotPassword(body.email); }
  @Post('reset-password') @RateLimit(5, 300000) resetPassword(@Body() body: ResetPasswordDto) { return this.auth.resetPassword(body); }
}
