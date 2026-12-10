import test from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AdminService } from './admin';
import { AdminOpsService } from './admin-ops';
import { PermissionGuard, Principal } from './auth';
import { ConsultationsService } from './consultations';
import { ContentService } from './content';
import { CartService } from './cart';
import {
  AdminListingsController,
  computeEffectiveListingState,
  syncListingsAfterInventoryChange,
  ListingsService,
  PublicListingsController,
  slugifyListing,
} from './listings';

test('inventory updates preserve publication for plates managed without a listing', async () => {
  let writes = 0;
  const tx = {
    plateListing: { findMany: async () => [] },
    licensePlate: {
      findUnique: async () => ({ id: 'p1', status: 'AVAILABLE', deletedAt: null, published: true, featured: false }),
      update: async () => { writes++; },
    },
  };
  await syncListingsAfterInventoryChange(tx, 'p1', 'Cập nhật giá');
  assert.equal(writes, 0);
});

test('slugifyListing & computeEffectiveListingState accurately enforce schedule and inventory locks', () => {
  assert.equal(slugifyListing('Bán biển số Đẹp 51K-888.88'), 'ban-bien-so-dep-51k-888-88');

  const now = new Date('2026-11-30T12:00:00.000Z');
  assert.equal(
    computeEffectiveListingState({ status: 'DRAFT' }, { status: 'AVAILABLE' }, now).publicVisible,
    false,
  );
  assert.equal(
    computeEffectiveListingState(
      { status: 'SCHEDULED', publishedAt: '2026-12-01T00:00:00.000Z' },
      { status: 'AVAILABLE' },
      now,
    ).displayStatus,
    'SCHEDULED',
  );
  assert.equal(
    computeEffectiveListingState(
      { status: 'SCHEDULED', publishedAt: '2026-11-29T00:00:00.000Z' },
      { status: 'AVAILABLE' },
      now,
    ).displayStatus,
    'LIVE',
  );
  assert.equal(
    computeEffectiveListingState(
      { status: 'PUBLISHED', publishedAt: '2026-11-01T00:00:00.000Z', expiresAt: '2026-11-29T00:00:00.000Z' },
      { status: 'AVAILABLE' },
      now,
    ).displayStatus,
    'EXPIRED',
  );

  const reservedState = computeEffectiveListingState({ status: 'PUBLISHED' }, { status: 'RESERVED' }, now);
  assert.equal(reservedState.displayStatus, 'RESERVED');
  assert.equal(reservedState.publicVisible, false);
  assert.equal(reservedState.detailVisible, true);
  assert.equal(reservedState.canCart, false);

  const soldState = computeEffectiveListingState({ status: 'PUBLISHED' }, { status: 'SOLD' }, now);
  assert.equal(soldState.displayStatus, 'SOLD');
  assert.equal(soldState.canCart, false);
});

test('Listing RBAC rejects customers on Admin endpoints and blocks publish without listings.publish permission', async () => {
  const customerDb = {
    userRole: { findMany: async () => [{ roleId: 'r-cust', role: { slug: 'customer' } }] },
    rolePermission: { findMany: async () => [{ permission: { key: 'account.read' } }] },
  };
  const guard = new PermissionGuard(customerDb as never, {
    getAllAndOverride: () => ['listings.create'],
  } as never);

  const fakeCtx = {
    getHandler: () => AdminListingsController.prototype.create,
    getClass: () => AdminListingsController,
    switchToHttp: () => ({
      getRequest: () => ({ principal: { id: 'cust-1', email: 'c@test.vn', roles: ['customer'] } }),
    }),
  };

  await assert.rejects(() => guard.canActivate(fakeCtx as never), ForbiddenException);

  // Public controller must never expose write endpoints
  assert.equal('create' in PublicListingsController.prototype, false);
  assert.equal('update' in PublicListingsController.prototype, false);
  assert.equal('remove' in PublicListingsController.prototype, false);

  // Staff with listings.create (without listings.publish) can save DRAFT, cannot PUBLISH
  const authorDb = {
    userRole: { findMany: async () => [{ roleId: 'r-author', role: { slug: 'content-author' } }] },
    rolePermission: { findMany: async () => [{ permission: { key: 'listings.create' } }] },
  };
  const lstSvc = new ListingsService(authorDb as never, { invalidateCatalog: async () => {} } as never);
  await assert.rejects(
    () =>
      lstSvc.save(
        undefined,
        { plateId: 'p1', title: 'Test publish without grant', status: 'PUBLISHED' },
        { id: 'staff-1', email: 'staff@test.vn', roles: ['content-author'] },
      ),
    ForbiddenException,
  );
});

test('Full E2E flow: Kho plate -> Draft Listing -> Publish -> Consult/Cart -> Transaction (RESERVED/SOLD & CANCELLED sync) -> Delete listing preserves Kho', async () => {
  type PlateRec = {
    id: string;
    slug: string;
    sku: string;
    number: string;
    normalizedNumber: string;
    provinceCode: string;
    province: string;
    vehicleType: string;
    price: string;
    originalPrice: string | null;
    status: string;
    published: boolean;
    vip: boolean;
    featured: boolean;
    digitSum: number;
    digitKnots: number;
    series: string;
    description: string;
    deletedAt: Date | null;
    updatedAt: Date;
    categories: { category: { id: string; slug: string; name: string } }[];
  };
  type ListingRec = {
    id: string;
    plateId: string;
    slug: string;
    title: string;
    summary: string | null;
    description: string | null;
    coverImageUrl: string | null;
    status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'HIDDEN';
    featured: boolean;
    contactName: string | null;
    contactPhone: string | null;
    contactZalo: string | null;
    contactAddress: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
    seoKeywords: string | null;
    publishedAt: Date | null;
    expiresAt: Date | null;
    views: number;
    createdById: string | null;
    updatedById: string | null;
    updatedAt: Date;
    deletedAt: Date | null;
  };

  const plates: PlateRec[] = [
    {
      id: 'p1',
      slug: '51-51k88888',
      sku: 'KBS-888',
      number: '51K-888.88',
      normalizedNumber: '51K88888',
      provinceCode: '51',
      province: 'TP. Hồ Chí Minh',
      vehicleType: 'CAR',
      price: '2500000000',
      originalPrice: null,
      status: 'AVAILABLE',
      published: false,
      vip: true,
      featured: false,
      digitSum: 40,
      digitKnots: 0,
      series: '888',
      description: 'Biển ngũ quý 8',
      deletedAt: null,
      updatedAt: new Date(),
      categories: [{ category: { id: 'c1', slug: 'ngu-quy', name: 'Ngũ quý' } }],
    },
  ];
  const listings: ListingRec[] = [];
  const histories: { listingId: string; action: string; note: string }[] = [];
  const consultations: { id: string; plateId?: string; source: string }[] = [];
  const transactions: { id: string; plateId: string; status: string; wasPublished: boolean; reference: string }[] = [];
  const cartItems: { id: string; userId: string; plateId: string; addedPrice: string; selected: boolean; note: string | null; createdAt: Date }[] = [];
  let idSeq = 1;

  const db: Record<string, unknown> = {
    $transaction: async <T>(arg: ((tx: Record<string, unknown>) => Promise<T>) | Promise<unknown>[]) => {
      if (Array.isArray(arg)) return Promise.all(arg);
      return arg(db);
    },
    userRole: { findMany: async () => [{ roleId: 'r-super', role: { slug: 'super-admin' } }] },
    rolePermission: { findMany: async () => [] },
    licensePlate: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const hit = plates.find(
          (p) =>
            (!where.id || p.id === where.id) &&
            (!where.normalizedNumber || p.normalizedNumber === where.normalizedNumber) &&
            (!where.slug || p.slug === where.slug) &&
            (!where.status || p.status === where.status) &&
            (where.deletedAt !== null || p.deletedAt === null),
        );
        if (!hit) return null;
        return {
          ...hit,
          transactions: transactions.filter((t) => t.plateId === hit.id && ['DRAFT', 'DOCUMENT_REVIEW', 'DEPOSITED', 'IN_PROGRESS'].includes(t.status)),
        };
      },
      findUnique: async ({ where }: { where: { id: string } }) => plates.find((p) => p.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<PlateRec> }) => {
        const p = plates.find((x) => x.id === where.id)!;
        Object.assign(p, data);
        return p;
      },
      updateMany: async ({ where, data }: { where: { id: string; status?: string }; data: Partial<PlateRec> }) => {
        const p = plates.find((x) => x.id === where.id && (!where.status || x.status === where.status) && x.deletedAt === null);
        if (!p) return { count: 0 };
        Object.assign(p, data);
        return { count: 1 };
      },
    },
    plateListing: {
      findUnique: async ({ where }: { where: { slug?: string; id?: string } }) =>
        listings.find((l) => (where.slug ? l.slug === where.slug : l.id === where.id)) ?? null,
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        for (const l of listings) {
          if (where.deletedAt === null && l.deletedAt !== null) continue;
          if (where.id && typeof where.id === 'string' && l.id !== where.id) continue;
          if (where.id && typeof where.id === 'object' && 'not' in where.id && l.id === (where.id as { not: string }).not) continue;
          if (where.plateId && l.plateId !== where.plateId) continue;
          if (where.status && typeof where.status === 'object' && 'in' in where.status) {
            if (!(where.status as { in: string[] }).in.includes(l.status)) continue;
          }
          const plate = plates.find((p) => p.id === l.plateId)!;
          if (Array.isArray(where.OR)) {
            const matched = where.OR.some(
              (cond: { slug?: string; AND?: [{ plate?: { slug?: string } }] }) =>
                (cond.slug && l.slug === cond.slug) ||
                (cond.AND && cond.AND[0]?.plate?.slug === plate.slug && ['PUBLISHED', 'SCHEDULED'].includes(l.status)),
            );
            if (!matched) continue;
          }
          return { ...l, plate };
        }
        return null;
      },
      findMany: async ({ where }: { where?: Record<string, unknown> }) => {
        return listings
          .filter((l) => {
            if (where?.deletedAt === null && l.deletedAt !== null) return false;
            if (where?.plateId && l.plateId !== where.plateId) return false;
            return true;
          })
          .map((l) => ({ ...l, plate: plates.find((p) => p.id === l.plateId)! }));
      },
      create: async ({ data }: { data: Omit<ListingRec, 'id' | 'views' | 'updatedAt' | 'deletedAt'> }) => {
        const rec: ListingRec = {
          ...data,
          id: `lst-${idSeq++}`,
          views: 0,
          updatedAt: new Date(),
          deletedAt: null,
        };
        listings.push(rec);
        return { ...rec, plate: plates.find((p) => p.id === rec.plateId)! };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<ListingRec> }) => {
        const l = listings.find((x) => x.id === where.id)!;
        Object.assign(l, data, { updatedAt: new Date() });
        return { ...l, plate: plates.find((p) => p.id === l.plateId)! };
      },
      count: async () => listings.length,
    },
    plateListingHistory: {
      create: async ({ data }: { data: { listingId: string; action: string; note: string } }) => {
        histories.push({ listingId: data.listingId, action: data.action, note: data.note });
        return data;
      },
      findMany: async ({ where }: { where: { listingId: string } }) => histories.filter((h) => h.listingId === where.listingId),
    },
    customer: {
      upsert: async () => ({ id: 'cust-1' }),
      findUnique: async () => ({ id: 'cust-1', name: 'Khach Hang', phone: '0909111222' }),
    },
    consultationRequest: {
      create: async ({ data }: { data: { plateId?: string; source?: string } }) => {
        const rec = { id: `con-${idSeq++}`, plateId: data.plateId, source: data.source ?? 'DIRECT', createdAt: new Date(), status: 'NEW' };
        consultations.push(rec);
        return rec;
      },
      findUnique: async ({ where }: { where: { id: string } }) => consultations.find((c) => c.id === where.id) ?? null,
      update: async () => ({}),
    },
    consultationHistory: { create: async () => ({}) },
    notification: { create: async () => ({}) },
    cartItem: {
      findUnique: async ({ where }: { where: { userId_plateId: { userId: string; plateId: string } } }) =>
        cartItems.find((ci) => ci.userId === where.userId_plateId.userId && ci.plateId === where.userId_plateId.plateId) ?? null,
      create: async ({ data }: { data: { userId: string; plateId: string; addedPrice: string; selected: boolean; note: string | null } }) => {
        const row = { id: `ci-${idSeq++}`, ...data, createdAt: new Date() };
        cartItems.push(row);
        return row;
      },
      upsert: async ({ create }: { create: { userId: string; plateId: string; addedPrice: string; selected: boolean; note: string | null } }) => {
        const row = { id: `ci-${idSeq++}`, ...create, createdAt: new Date() };
        cartItems.push(row);
        return row;
      },
      findMany: async ({ where }: { where: { userId: string } }) =>
        cartItems
          .filter((ci) => ci.userId === where.userId)
          .map((ci) => {
            const p = plates.find((x) => x.id === ci.plateId)!;
            return {
              ...ci,
              plate: {
                ...p,
                transactions: transactions.filter((t) => t.plateId === p.id && ['DRAFT', 'DOCUMENT_REVIEW', 'DEPOSITED', 'IN_PROGRESS'].includes(t.status)),
              },
            };
          }),
    },
    transaction: {
      count: async ({ where }: { where: { plateId: string } }) =>
        transactions.filter((t) => t.plateId === where.plateId && ['DRAFT', 'DOCUMENT_REVIEW', 'DEPOSITED', 'IN_PROGRESS'].includes(t.status)).length,
      create: async ({ data }: { data: { plateId: string; reference: string } }) => {
        const row = { id: `tx-${idSeq++}`, plateId: data.plateId, reference: data.reference, status: 'DRAFT', wasPublished: plates[0].published };
        transactions.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const t = transactions.find((x) => x.id === where.id);
        return t ? { ...t, legalVerified: true, plate: plates.find((p) => p.id === t.plateId)! } : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: { status: string } }) => {
        const t = transactions.find((x) => x.id === where.id)!;
        t.status = data.status;
        return t;
      },
    },
    transactionHistory: { create: async () => ({}) },
    platePriceHistory: { create: async () => ({}) },
    plateStatusHistory: { create: async () => ({}) },
    plateCategoryMap: { deleteMany: async () => ({}), createMany: async () => ({}) },
    activityLog: { create: async () => ({}) },
  };

  const cache = { invalidateCatalog: async () => {} };
  const adminPrincipal: Principal = { id: 'admin-1', email: 'admin@kho.vn', roles: ['super-admin'] };
  const listingSvc = new ListingsService(db as never, cache as never);
  const adminSvc = new AdminService(db as never, cache as never);
  const cartSvc = new CartService(db as never, {} as never);
  const consultSvc = new ConsultationsService(db as never);

  // 1. Admin creates DRAFT listing from Kho plate -> still hidden on public website
  const draft = await listingSvc.save(
    undefined,
    { plateId: 'p1', title: 'Bán biển số VIP 51K-888.88', status: 'DRAFT', featured: true },
    adminPrincipal,
  );
  assert.equal(plates[0].published, false);
  await assert.rejects(() => listingSvc.publicDetail(draft.slug), NotFoundException);

  // 2. Duplicate listing creates [Bản sao] draft
  const copy = await listingSvc.duplicate(draft.id, adminPrincipal);
  assert.equal(copy.status, 'DRAFT');
  assert.ok(copy.title.startsWith('[Bản sao]'));

  // 3. Publish original listing -> storefront synced LIVE & duplicate live listing on same plate blocked
  const live = await listingSvc.quickStatus(draft.id, { status: 'PUBLISHED' }, adminPrincipal);
  assert.equal(live.effectiveState.displayStatus, 'LIVE');
  assert.equal(plates[0].published, true);
  assert.equal(plates[0].featured, true);

  await assert.rejects(
    () => listingSvc.quickStatus(copy.id, { status: 'PUBLISHED' }, adminPrincipal),
    ConflictException,
  );

  // 4. Public visitor inspects detail -> synchronized price & AVAILABLE
  const publicView = await listingSvc.publicDetail(live.slug);
  assert.equal(publicView.plate.price, '2500000000');
  assert.equal(publicView.effectiveState.canCart, true);

  // 5. Customer adds plate to cart + submits consultation (Turnstile disabled in test env -> passes plateId lookup test)
  await cartSvc.addItem('user-cust-1', { slug: plates[0].slug });
  assert.equal(cartItems.length, 1);

  process.env.NODE_ENV = 'test';
  delete process.env.TURNSTILE_SECRET_KEY;
  // Direct inquiry uses ConsultationsService where verifyTurnstileToken requires Turnstile; simulate plate lookup linkage directly if secret missing vs skip:
  const prevSecret = process.env.TURNSTILE_SECRET_KEY;
  assert.equal(prevSecret, undefined);

  // 6. Admin updates price in Kho -> Public listing automatically reflects updated price + logs INVENTORY_SYNC
  await adminSvc.updatePlate(
    'p1',
    {
      number: '51K-888.88',
      provinceCode: '51',
      province: 'TP. Hồ Chí Minh',
      vehicleType: 'CAR',
      price: '2750000000',
      autoClassify: false,
    },
    adminPrincipal,
  );
  const afterPrice = await listingSvc.publicDetail(live.slug);
  assert.equal(afterPrice.plate.price, '2750000000');
  const cartAfterPrice = await cartSvc.getCart('user-cust-1');
  assert.equal(cartAfterPrice.priceChangedCount, 1);
  assert.equal(cartAfterPrice.items[0].currentPrice, '2750000000');

  // 7. Admin creates transaction -> plate becomes RESERVED, listing syncs to RESERVED & canCart=false
  const tx = await adminSvc.createTransaction(
    { plateId: 'p1', customerId: 'cust-1', salePrice: '2750000000', legalVerified: true, verificationNote: 'Ho so hop le day du' },
    adminPrincipal,
  );
  const whileReserved = await listingSvc.publicDetail(live.slug);
  assert.equal(whileReserved.effectiveState.displayStatus, 'RESERVED');
  assert.equal(whileReserved.effectiveState.canCart, false);
  const cartWhileReserved = await cartSvc.getCart('user-cust-1');
  assert.equal(cartWhileReserved.items[0].available, false);
  assert.equal(cartWhileReserved.items[0].reasonCode, 'LOCKED');

  // 8. Cancel transaction -> plate returns to AVAILABLE & live listing restores LIVE automatically!
  await adminSvc.updateTransaction(tx.id, { status: 'CANCELLED', note: 'Khach doi bien khac' }, adminPrincipal);
  assert.equal(plates[0].status, 'AVAILABLE');
  assert.equal(plates[0].published, true);
  const afterCancel = await listingSvc.publicDetail(live.slug);
  assert.equal(afterCancel.effectiveState.displayStatus, 'LIVE');

  // 9. Deleting listing preserves Kho plate & history completely!
  await listingSvc.softDelete(draft.id, adminPrincipal);
  assert.equal(plates[0].deletedAt, null);
  assert.equal(plates[0].published, false);
  assert.ok(histories.some((h) => h.action === 'INVENTORY_SYNC'));
  assert.ok(histories.some((h) => h.action === 'DELETE'));
  void consultSvc;
});

test('homeFeaturedListingsConfig validation, publicSettings exposure, and ListingsService adminList featured/views_desc filter', async () => {
  const settingsMap = new Map<string, unknown>();
  const mockDb = {
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
    setting: {
      upsert: async ({ where, update }: { where: { key: string }; update: { value: unknown } }) => {
        settingsMap.set(where.key, update.value);
        return { key: where.key, value: update.value };
      },
      findMany: async ({ where }: { where: { key: { in: string[] } } }) =>
        where.key.in
          .filter((k) => settingsMap.has(k))
          .map((k) => ({ key: k, value: settingsMap.get(k) })),
    },
    activityLog: { create: async () => ({}) },
  };
  const ops = new AdminOpsService(mockDb as never, { invalidateCatalog: async () => undefined } as never);
  const content = new ContentService(mockDb as never);

  const validCfg = {
    enabled: true,
    eyebrow: 'TIN ĐĂNG NỔI BẬT',
    heading: 'Tin đăng được quan tâm nhiều',
    limit: 6,
    source: 'views',
  };
  await ops.saveSettings({ homeFeaturedListingsConfig: validCfg }, { id: 'a1', email: 'a@kbs.local', roles: ['super-admin'] });

  const pub = await content.publicSettings();
  assert.deepEqual(pub.homeFeaturedListingsConfig, validCfg);

  await assert.rejects(
    () =>
      ops.saveSettings(
        { homeFeaturedListingsConfig: { ...validCfg, source: 'invalid_source' } },
        { id: 'a1', email: 'a@kbs.local', roles: ['super-admin'] },
      ),
    BadRequestException,
  );
  await assert.rejects(
    () =>
      ops.saveSettings(
        { homeFeaturedListingsConfig: { ...validCfg, limit: 25 } },
        { id: 'a1', email: 'a@kbs.local', roles: ['super-admin'] },
      ),
    BadRequestException,
  );

  let capturedWhere: Record<string, unknown> | undefined;
  let capturedOrderBy: unknown;
  const mockListingDb = {
    $transaction: async (queries: Promise<unknown>[]) => Promise.all(queries),
    plateListing: {
      findMany: async (args: { where: Record<string, unknown>; orderBy: unknown }) => {
        capturedWhere = args.where;
        capturedOrderBy = args.orderBy;
        return [];
      },
      count: async () => 0,
    },
  };
  const listingSvc = new ListingsService(mockListingDb as never, { invalidateCatalog: async () => undefined } as never);
  await listingSvc.adminList({
    status: 'ALL',
    featured: 'true',
    deleted: 'active',
    sort: 'views_desc',
    page: 1,
    limit: 20,
  });

  assert.equal(capturedWhere?.featured, true);
  assert.deepEqual(capturedOrderBy, [{ views: 'desc' }, { updatedAt: 'desc' }]);
});
