import test from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AdminService } from './admin';
import { AdminOpsService } from './admin-ops';
import { AuthService } from './auth';
import { optimizeAndSaveBannerImage, removeLocalBannerFileIfUnused } from './banner-upload';
import { ContentService } from './content';

test('optimizeAndSaveBannerImage rejects empty, oversized, and SVG/non-image payloads', async () => {
  await assert.rejects(
    () => optimizeAndSaveBannerImage(undefined, 'desktop', 'HOME_TOP'),
    BadRequestException,
  );

  await assert.rejects(
    () =>
      optimizeAndSaveBannerImage(
        { originalname: 'huge.png', buffer: Buffer.alloc(16), size: 11 * 1024 * 1024 },
        'desktop',
        'HOME_TOP',
      ),
    BadRequestException,
  );

  const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>');
  await assert.rejects(
    () =>
      optimizeAndSaveBannerImage(
        { originalname: 'evil.svg', buffer: svgBytes, size: svgBytes.length },
        'desktop',
        'HOME_TOP',
      ),
    BadRequestException,
  );
});

test('optimizeAndSaveBannerImage scales proportionally to WebP without distortion and cleans up unreferenced files', async () => {
  const pngBuffer = await sharp({
    create: { width: 2400, height: 800, channels: 4, background: { r: 20, g: 20, b: 19, alpha: 1 } },
  })
    .png()
    .toBuffer();

  const savedDesktop = await optimizeAndSaveBannerImage(
    { originalname: 'hero.png', buffer: pngBuffer, size: pngBuffer.length },
    'desktop',
    'HOME_TOP',
  );
  const diskPathDesktop = resolve(process.cwd(), 'uploads', 'banners', savedDesktop.fileName);

  try {
    assert.equal(savedDesktop.mimeType, 'image/webp');
    assert.match(savedDesktop.url, /^\/api\/banners\/media\/bn-.*\.webp$/);
    assert.equal(savedDesktop.width, 1920);
    assert.equal(savedDesktop.height, 640);
    assert.equal(existsSync(diskPathDesktop), true);
  } finally {
    await removeLocalBannerFileIfUnused(savedDesktop.url, true);
    assert.equal(existsSync(diskPathDesktop), true);
    await removeLocalBannerFileIfUnused(savedDesktop.url, false);
    assert.equal(existsSync(diskPathDesktop), false);
  }
});

test('AdminService banner lifecycle validates schedule, persists position/ctaLabel, reorders, toggles, and deletes', async () => {
  const logs: string[] = [];
  let cacheInvalidated = 0;
  let stored = [
    {
      id: 'b1',
      title: 'Banner 1',
      subtitle: 'Mo ta 1',
      ctaLabel: 'Xem ngay',
      position: 'HOME_TOP',
      imageUrl: '/api/banners/media/bn-1.webp',
      mobileImageUrl: '/api/banners/media/bn-1-m.webp',
      linkUrl: '/plates',
      active: true,
      sortOrder: 0,
      startsAt: null as Date | null,
      endsAt: null as Date | null,
      updatedAt: new Date(),
    },
  ];

  const mockDb = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mockDb),
    banner: {
      findMany: async () => [...stored].sort((a, b) => a.sortOrder - b.sortOrder),
      findUnique: async ({ where }: { where: { id: string } }) => stored.find((x) => x.id === where.id) ?? null,
      create: async ({ data }: { data: (typeof stored)[number] }) => {
        const next = { ...data, id: 'b2', updatedAt: new Date() };
        stored.push(next);
        return next;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<(typeof stored)[number]> }) => {
        const idx = stored.findIndex((x) => x.id === where.id);
        if (idx < 0) throw { code: 'P2025' };
        stored[idx] = { ...stored[idx], ...data };
        return stored[idx];
      },
      updateMany: async ({ where, data }: { where: { id: string }; data: Partial<(typeof stored)[number]> }) => {
        const idx = stored.findIndex((x) => x.id === where.id);
        if (idx >= 0) stored[idx] = { ...stored[idx], ...data };
        return { count: idx >= 0 ? 1 : 0 };
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = stored.findIndex((x) => x.id === where.id);
        const [removed] = stored.splice(idx, 1);
        return removed;
      },
      count: async () => 0,
    },
    activityLog: {
      create: async ({ data }: { data: { action: string } }) => {
        logs.push(data.action);
        return data;
      },
    },
  };

  const mockCache = {
    invalidateCatalog: async () => {
      cacheInvalidated += 1;
    },
  };

  const service = new AdminService(mockDb as never, mockCache as never);
  const principal = { id: 'admin-1', email: 'admin@test.local', roles: ['super-admin'] };

  await assert.rejects(
    () =>
      service.saveBanner(
        undefined,
        {
          title: 'Invalid Schedule',
          imageUrl: '/api/banners/media/x.webp',
          startsAt: '2026-12-10T10:00:00.000Z',
          endsAt: '2026-12-09T10:00:00.000Z',
        } as never,
        principal,
      ),
    BadRequestException,
  );

  const created = await service.saveBanner(
    undefined,
    {
      title: 'Khuyen mai Tet',
      subtitle: 'Giam phi ho so',
      ctaLabel: 'Chon bien ngay',
      position: 'INVENTORY_TOP',
      imageUrl: '/api/banners/media/bn-2.webp',
      mobileImageUrl: '/api/banners/media/bn-2-m.webp',
      linkUrl: '/plates?vip=true',
      active: true,
      sortOrder: 1,
      startsAt: '2026-11-01T00:00:00.000Z',
      endsAt: '2026-12-31T23:59:59.000Z',
    } as never,
    principal,
  );
  assert.equal(created.position, 'INVENTORY_TOP');
  assert.equal(created.ctaLabel, 'Chon bien ngay');

  const toggled = await service.toggleBanner('b2', principal);
  assert.equal(toggled.active, false);

  const reordered = await service.reorderBanners(
    [
      { id: 'b2', sortOrder: 0 },
      { id: 'b1', sortOrder: 1 },
    ],
    principal,
  );
  assert.deepEqual(
    reordered.map((x) => x.id),
    ['b2', 'b1'],
  );

  await assert.rejects(() => service.deleteBanner('missing-id', principal), NotFoundException);
  const deleted = await service.deleteBanner('b2', principal);
  assert.deepEqual(deleted, { ok: true });
  assert.equal(stored.length, 1);
  assert.deepEqual(logs, ['banner.create', 'banner.toggle', 'banner.reorder', 'banner.delete']);
  assert.equal(cacheInvalidated, 4);
});

test('ContentService.banners filters active schedule & valid position, and publicSettings exposes slider keys', async () => {
  let capturedWhere: Record<string, unknown> | undefined;
  let capturedSettingsKeys: string[] | undefined;

  const mockDb = {
    banner: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        capturedWhere = where;
        return [];
      },
    },
    setting: {
      findMany: async ({ where }: { where: { key: { in: string[] } } }) => {
        capturedSettingsKeys = where.key.in;
        return [
          { key: 'bannerSliderAutoPlay', value: 'true' },
          { key: 'bannerSliderIntervalMs', value: '4500' },
        ];
      },
    },
  };

  const content = new ContentService(mockDb as never);
  await content.banners('INVENTORY_TOP');
  assert.equal(capturedWhere?.position, 'INVENTORY_TOP');
  assert.equal(capturedWhere?.active, true);
  assert.ok(Array.isArray(capturedWhere?.AND));

  await content.banners('UNKNOWN_SLOT');
  assert.equal('position' in (capturedWhere ?? {}), false);

  const pub = await content.publicSettings();
  assert.ok(capturedSettingsKeys?.includes('bannerSliderAutoPlay'));
  assert.ok(capturedSettingsKeys?.includes('bannerSliderIntervalMs'));
  assert.equal(pub.bannerSliderAutoPlay, 'true');
  assert.equal(pub.bannerSliderIntervalMs, '4500');
});

test('AuthService.me returns unique RBAC permission keys alongside role objects', async () => {
  const mockDb = {
    user: {
      findUnique: async () => ({
        id: 'u1',
        email: 'staff@kho.vn',
        fullName: 'Staff Banner',
        phone: '0900000000',
        twoFactorEnabled: false,
        roles: [
          {
            role: {
              slug: 'banner-editor',
              name: 'Bien tap Banner',
              rolePermissions: [
                { permission: { key: 'banners.read' } },
                { permission: { key: 'banners.create' } },
              ],
            },
          },
          {
            role: {
              slug: 'banner-reviewer',
              name: 'Duyet Banner',
              rolePermissions: [
                { permission: { key: 'banners.read' } },
                { permission: { key: 'banners.update' } },
              ],
            },
          },
        ],
      }),
    },
  };

  const auth = new AuthService(mockDb as never);
  const me = await auth.me('u1');
  assert.deepEqual(
    me.roles.map((r) => r.slug),
    ['banner-editor', 'banner-reviewer'],
  );
  assert.deepEqual(me.permissions, ['banners.read', 'banners.create', 'banners.update']);
});

test('AdminService.saveBanner validates HOME_SHELF placement/dimensions and ContentService filters by homeShelfId', async () => {
  let savedRows: Record<string, unknown>[] = [];
  let capturedWhere: Record<string, unknown> | undefined;
  let capturedSettingValue: unknown;

  const mockDb = {
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
    banner: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `bn-${savedRows.length + 1}`, ...data };
        savedRows.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const idx = savedRows.findIndex((r) => r.id === where.id);
        if (idx < 0) throw { code: 'P2025' };
        savedRows[idx] = { ...savedRows[idx], ...data };
        return savedRows[idx];
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        capturedWhere = where;
        return savedRows;
      },
    },
    setting: {
      upsert: async ({ create }: { create: { value: unknown } }) => {
        capturedSettingValue = create.value;
        return create;
      },
    },
    activityLog: { create: async () => ({}) },
  };
  const mockCache = { invalidateCatalog: async () => {} };
  const service = new AdminService(mockDb as never, mockCache as never);
  const ops = new AdminOpsService(mockDb as never, mockCache as never);
  const content = new ContentService(mockDb as never);
  const principal = { id: 'admin-1', email: 'admin@test.local', roles: ['super-admin'] };

  await assert.rejects(
    () =>
      service.saveBanner(
        undefined,
        { position: 'HOME_SHELF', imageUrl: '/api/banners/media/bn-1.webp' } as never,
        principal,
      ),
    BadRequestException,
  );

  await assert.rejects(
    () =>
      service.saveBanner(
        undefined,
        {
          position: 'HOME_SHELF',
          homeShelfId: 'shelf-vip',
          shelfPlacement: 'LEFT',
          sizePreset: 'CUSTOM',
          imageUrl: '/api/banners/media/bn-1.webp',
        } as never,
        principal,
      ),
    BadRequestException,
  );

  const created = await service.saveBanner(
    undefined,
    {
      title: 'Khối VIP trái',
      position: 'HOME_SHELF',
      homeShelfId: 'shelf-vip',
      shelfPlacement: 'LEFT',
      sizePreset: 'CUSTOM',
      width: 280,
      height: 360,
      imageUrl: '/api/banners/media/bn-left.webp',
      active: true,
      sortOrder: 0,
    } as never,
    principal,
  );
  assert.equal(created.position, 'HOME_SHELF');
  assert.equal(created.homeShelfId, 'shelf-vip');
  assert.equal(created.shelfPlacement, 'LEFT');
  assert.equal(created.sizePreset, 'CUSTOM');
  assert.equal(created.width, 280);
  assert.equal(created.height, 360);

  const switchedBack = await service.saveBanner(
    created.id,
    {
      title: 'Đổi về đầu trang',
      position: 'HOME_TOP',
      imageUrl: '/api/banners/media/bn-left.webp',
      active: true,
      sortOrder: 0,
    } as never,
    principal,
  );
  assert.equal(switchedBack.homeShelfId, null);
  assert.equal(switchedBack.shelfPlacement, null);

  await content.banners('HOME_SHELF', 'shelf-vip');
  assert.equal(capturedWhere?.position, 'HOME_SHELF');
  assert.equal(capturedWhere?.homeShelfId, 'shelf-vip');

  const shelfPayload = [{ id: 'shelf-vip', title: 'Biển số VIP', filter: 'vip', value: '' }];
  await ops.saveSettings({ homePlateShelves: shelfPayload }, principal);
  assert.deepEqual(capturedSettingValue, shelfPayload);
});
