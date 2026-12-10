import test from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import { UnauthorizedException, ValidationPipe } from '@nestjs/common';
import * as argon2 from 'argon2';
import { ACCESS_COOKIE, AccessGuard, AuthController, AuthService, LoginDto, REFRESH_COOKIE, extractAccessToken } from './auth';

const TEST_SECRET = 'test-jwt-secret-key-at-least-32-chars-long';

function withJwtEnv(fn: () => Promise<void> | void) {
  const prevJwt = process.env.JWT_SECRET;
  const prevAuth = process.env.AUTH_SECRET;
  const prevTtl = process.env.JWT_ACCESS_TTL_SECONDS;
  process.env.JWT_SECRET = TEST_SECRET;
  process.env.AUTH_SECRET = TEST_SECRET;
  process.env.JWT_ACCESS_TTL_SECONDS = '900';
  return Promise.resolve(fn()).finally(() => {
    if (prevJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwt;
    if (prevAuth === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevAuth;
    if (prevTtl === undefined) delete process.env.JWT_ACCESS_TTL_SECONDS;
    else process.env.JWT_ACCESS_TTL_SECONDS = prevTtl;
  });
}

function signCustomJwt(header: Record<string, unknown>, payload: Record<string, unknown>, secret = TEST_SECRET) {
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const input = `${h}.${p}`;
  const sig = createHmac('sha256', secret).update(input).digest('base64url');
  return `${input}.${sig}`;
}

test('extractAccessToken prefers Bearer header and ignores sentinel values', () => {
  assert.equal(
    extractAccessToken({
      headers: { authorization: 'Bearer fresh.jwt.token' },
      cookies: { [ACCESS_COOKIE]: 'stale.cookie.token' },
    } as never),
    'fresh.jwt.token',
  );
  assert.equal(
    extractAccessToken({
      headers: { authorization: 'Bearer null' },
      cookies: { [ACCESS_COOKIE]: 'cookie.jwt.token' },
    } as never),
    'cookie.jwt.token',
  );
  assert.equal(
    extractAccessToken({
      headers: { authorization: 'Bearer undefined' },
      cookies: {},
    } as never),
    undefined,
  );
});

test('AuthService issues standard HS256 JWT access tokens with claims and verifies them strictly', async () => {
  await withJwtEnv(async () => {
    const db = {
      role: { upsert: async () => ({ id: 'role-cust', slug: 'customer' }) },
      $transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          user: { create: async () => ({ id: 'u-jwt-1', email: 'buyer@kbs.local' }) },
          customer: { upsert: async () => ({}) },
        }),
      refreshToken: { create: async () => ({}) },
    };
    const auth = new AuthService(db as never);
    const issued = await auth.register({
      email: 'buyer@kbs.local',
      fullName: 'Nguyen Van A',
      phone: '0912345678',
      password: 'VeryStrongPassword123',
    });

    assert.equal(issued.expiresIn, 900);
    const parts = issued.access.split('.');
    assert.equal(parts.length, 3);
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    assert.deepEqual(header, { alg: 'HS256', typ: 'JWT' });
    assert.equal(payload.sub, 'u-jwt-1');
    assert.equal(payload.id, 'u-jwt-1');
    assert.equal(payload.email, 'buyer@kbs.local');
    assert.deepEqual(payload.roles, ['customer']);
    assert.equal(payload.iss, 'kho-bien-so');
    assert.equal(payload.aud, 'kho-web');
    assert.equal(payload.type, 'access');
    assert.equal(typeof payload.jti, 'string');
    assert.equal(payload.exp - payload.iat, 900);

    const verified = auth.verify(issued.access);
    assert.deepEqual(verified, { id: 'u-jwt-1', email: 'buyer@kbs.local', roles: ['customer'] });

    const now = Math.floor(Date.now() / 1000);
    const basePayload = {
      id: 'u-jwt-1',
      sub: 'u-jwt-1',
      email: 'buyer@kbs.local',
      roles: ['customer'],
      iss: 'kho-bien-so',
      aud: 'kho-web',
      jti: 'jti-1',
      type: 'access',
      iat: now,
      exp: now + 300,
    };

    assert.throws(() => auth.verify(signCustomJwt({ alg: 'none', typ: 'JWT' }, basePayload)), UnauthorizedException);
    assert.throws(() => auth.verify(signCustomJwt({ alg: 'HS256', typ: 'JWE' }, basePayload)), UnauthorizedException);
    assert.throws(
      () => auth.verify(signCustomJwt({ alg: 'HS256', typ: 'JWT' }, { ...basePayload, iss: 'other' })),
      UnauthorizedException,
    );
    assert.throws(
      () => auth.verify(signCustomJwt({ alg: 'HS256', typ: 'JWT' }, { ...basePayload, type: 'refresh' })),
      UnauthorizedException,
    );
    assert.throws(
      () => auth.verify(signCustomJwt({ alg: 'HS256', typ: 'JWT' }, { ...basePayload, exp: now - 10 })),
      UnauthorizedException,
    );
    assert.throws(() => auth.verify(`${issued.access.slice(0, -4)}xxxx`), UnauthorizedException);
  });
});

test('AccessGuard authenticates requests using Authorization Bearer JWT without cookies', async () => {
  await withJwtEnv(async () => {
    const token = signCustomJwt(
      { alg: 'HS256', typ: 'JWT' },
      {
        id: 'u-bearer',
        sub: 'u-bearer',
        email: 'staff@kbs.local',
        roles: ['sales'],
        iss: 'kho-bien-so',
        aud: 'kho-web',
        jti: 'jti-bearer',
        type: 'access',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 600,
      },
    );
    const db = {
      user: { findUnique: async ({ where }: { where: { id: string } }) => ({ status: where.id === 'u-bearer' ? 'ACTIVE' : 'DISABLED' }) },
    };
    const auth = new AuthService(db as never);
    const guard = new AccessGuard(auth, db as never);
    const req: { headers: Record<string, string>; cookies: Record<string, string>; principal?: unknown } = {
      headers: { authorization: `Bearer ${token}` },
      cookies: {},
    };
    const ctx = { switchToHttp: () => ({ getRequest: () => req }) };

    const ok = await guard.canActivate(ctx as never);
    assert.equal(ok, true);
    assert.deepEqual(req.principal, { id: 'u-bearer', email: 'staff@kbs.local', roles: ['sales'] });
  });
});

test('AuthController login, refresh, and logout issue Bearer accessToken and manage HttpOnly cookies', async () => {
  await withJwtEnv(async () => {
    const hash = await argon2.hash('ValidAdminPass123!', { type: argon2.argon2id });
    let storedRefreshHash = '';
    const db = {
      user: {
        findUnique: async () => ({
          id: 'u-ctl-1',
          email: 'ctl@kbs.local',
          status: 'ACTIVE',
          passwordHash: hash,
          twoFactorEnabled: false,
          twoFactorSecret: null,
          roles: [{ role: { slug: 'customer' } }],
        }),
      },
      activityLog: { create: async () => ({}) },
      refreshToken: {
        create: async ({ data }: { data: { tokenHash: string } }) => {
          storedRefreshHash = data.tokenHash;
          return {};
        },
        findUnique: async ({ where }: { where: { tokenHash: string } }) =>
          where.tokenHash === storedRefreshHash
            ? {
                id: 'rt-1',
                userId: 'u-ctl-1',
                revokedAt: null,
                expiresAt: new Date(Date.now() + 86400000),
                user: {
                  id: 'u-ctl-1',
                  email: 'ctl@kbs.local',
                  status: 'ACTIVE',
                  roles: [{ role: { slug: 'customer' } }],
                },
              }
            : null,
        updateMany: async () => ({ count: 1 }),
      },
      $transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          refreshToken: {
            updateMany: async () => ({ count: 1 }),
            create: async ({ data }: { data: { tokenHash: string } }) => {
              storedRefreshHash = data.tokenHash;
              return {};
            },
          },
        }),
    };

    const auth = new AuthService(db as never);
    const controller = new AuthController(auth);

    const cookiesSet: Record<string, { value: string; options: Record<string, unknown> }> = {};
    const cookiesCleared: string[] = [];
    let bodyOut: Record<string, unknown> | undefined;
    let statusOut = 200;
    const mockRes = {
      cookie: (name: string, value: string, options: Record<string, unknown>) => {
        cookiesSet[name] = { value, options };
      },
      clearCookie: (name: string) => {
        cookiesCleared.push(name);
      },
      json: (payload: Record<string, unknown>) => {
        bodyOut = payload;
        return payload;
      },
      status: (code: number) => {
        statusOut = code;
        return { send: () => undefined };
      },
    };

    const loginRes = (await controller.login(
      { email: 'ctl@kbs.local', password: 'ValidAdminPass123!' },
      mockRes as never,
    )) as unknown as Record<string, unknown>;

    assert.equal(loginRes.id, 'u-ctl-1');
    assert.equal(loginRes.email, 'ctl@kbs.local');
    assert.equal(loginRes.tokenType, 'Bearer');
    assert.equal(loginRes.expiresIn, 900);
    assert.equal(typeof loginRes.accessToken, 'string');
    assert.equal(cookiesSet[ACCESS_COOKIE]?.options.httpOnly, true);
    assert.equal(cookiesSet[ACCESS_COOKIE]?.options.sameSite, 'lax');
    assert.equal(cookiesSet[REFRESH_COOKIE]?.options.httpOnly, true);
    assert.equal(cookiesSet[REFRESH_COOKIE]?.options.sameSite, 'strict');

    const firstRefresh = cookiesSet[REFRESH_COOKIE].value;
    const refreshRes = (await controller.refresh(
      { cookies: { [REFRESH_COOKIE]: firstRefresh } } as never,
      mockRes as never,
    )) as unknown as Record<string, unknown>;
    assert.equal(refreshRes.tokenType, 'Bearer');
    assert.equal(typeof refreshRes.accessToken, 'string');
    assert.notEqual(cookiesSet[REFRESH_COOKIE].value, firstRefresh);

    await controller.logout({ cookies: { [REFRESH_COOKIE]: cookiesSet[REFRESH_COOKIE].value } } as never, mockRes as never);
    assert.equal(statusOut, 204);
    assert.deepEqual(cookiesCleared, [ACCESS_COOKIE, REFRESH_COOKIE]);
    assert.ok(bodyOut);
  });
});

test('staff sessions expire six hours after login despite refresh token rotation', async (t) => {
  await withJwtEnv(async () => {
    const startedAt = Date.UTC(2026, 11, 4, 0);
    const deadline = startedAt + 6 * 60 * 60 * 1000;
    let now = startedAt;
    t.mock.method(Date, 'now', () => now);
    const password = 'test-password-for-staff';
    const user = {
      id: 'staff-1', email: 'staff@example.com', status: 'ACTIVE',
      passwordHash: await argon2.hash(password), roles: [{ role: { slug: 'giam-sat-kho' } }],
    };
    let stored: { createdAt: Date; expiresAt: Date };
    const refreshToken = {
      create: async ({ data }: { data: { expiresAt: Date } }) => {
        stored = { createdAt: new Date(now), expiresAt: data.expiresAt };
      },
      findUnique: async () => ({ ...stored, id: 'refresh-1', userId: user.id, revokedAt: null, user }),
      updateMany: async () => ({ count: 1 }),
    };
    const db = {
      user: { findUnique: async () => user }, activityLog: { create: async () => ({}) }, refreshToken,
      $transaction: (fn: (tx: { refreshToken: typeof refreshToken }) => Promise<unknown>) => fn({ refreshToken }),
    };
    const auth = new AuthService(db as never);
    const session = await auth.login({ email: user.email, password });
    assert.equal(session.refreshExpiresAt.getTime(), deadline);

    now += 3 * 60 * 60 * 1000;
    const first = await auth.refresh(session.refresh);
    assert.equal(first.refreshExpiresAt.getTime(), deadline);

    now = deadline - 60_000;
    const last = await auth.refresh(first.refresh);
    assert.equal(last.refreshExpiresAt.getTime(), deadline);
    assert.equal(last.expiresIn, 60);
    assert.equal(auth.verify(last.access).id, user.id);

    now = deadline;
    assert.throws(() => auth.verify(last.access), UnauthorizedException);
    await assert.rejects(() => auth.refresh(last.refresh), UnauthorizedException);
  });
});

test('LoginDto accepts short non-empty passwords without enforcing 12-char minimum', async () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const parsed = await pipe.transform(
    { email: 'admin@kbs.local', password: '123456789' },
    { type: 'body', metatype: LoginDto },
  );
  assert.equal(parsed.password, '123456789');

  await assert.rejects(() =>
    pipe.transform({ email: 'admin@kbs.local', password: '' }, { type: 'body', metatype: LoginDto }),
  );
});
