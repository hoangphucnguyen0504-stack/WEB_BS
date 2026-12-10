import test from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import * as argon2 from 'argon2';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { AdminService, BulkPlateDto, EditPlateBatchDto } from './admin';
import { AdminOpsService } from './admin-ops';
import { PermissionGuard, Principal, RequirePermissions } from './auth';
import { safeExcelCell } from './import-export';
import { PlatesService } from './plates';

const principal: Principal = { id: 'admin-1', email: 'admin@kbs.local', roles: ['super-admin'] };

test('creating a custom role rejects a duplicate instead of updating its permissions', async () => {
  const tx = {
    role: {
      create: async () => { throw Object.assign(new Error('Duplicate role'), { code: 'P2002' }); },
      update: () => assert.fail('Create must not update a role'),
    },
    rolePermission: { deleteMany: () => assert.fail('Create must not remove existing grants') },
  };
  const db = {
    permission: { findMany: async () => [{ id: 'read-stock' }] },
    $transaction: (operation: (client: typeof tx) => Promise<unknown>) => operation(tx),
  };
  const service = new AdminService(db as never, {} as never);
  await assert.rejects(() => service.saveRole({ slug: 'giam-sat-kho', name: 'Giám sát kho', permissions: ['plates.read'] }, true), ConflictException);
});

test('staff creation hashes the password and writes the user, role, and audit entry together', async () => {
  const password = 'staff-test-password';
  const user = { id: 'staff-1', email: 'staff@example.com', fullName: 'Nhân viên', status: 'ACTIVE' };
  const tx = {
    user: {
      create: async ({ data, select }: { data: Record<string, unknown>; select: Record<string, boolean> }) => {
        assert.equal(data.email, user.email);
        assert.equal(data.fullName, user.fullName);
        assert.deepEqual(data.roles, { create: { roleId: 'sales-role' } });
        assert.ok(await argon2.verify(String(data.passwordHash), password));
        assert.equal(select.passwordHash, undefined);
        return user;
      },
    },
    activityLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        assert.deepEqual(data, {
          userId: principal.id, action: 'user.create', entity: 'user', entityId: user.id, detail: { roleSlug: 'sales' },
        });
      },
    },
  };
  const db = {
    role: { findUnique: async () => ({ id: 'sales-role', slug: 'sales' }) },
    $transaction: (operation: (client: typeof tx) => Promise<unknown>) => operation(tx),
  };
  const service = new AdminService(db as never, {} as never);
  assert.deepEqual(await service.createStaffUser({
    email: 'STAFF@example.com', fullName: ' Nhân viên ', password, roleSlug: 'sales',
  }, principal), user);
});

test('safeExcelCell escapes CSV/Excel formula injection prefixes', () => {
  assert.equal(safeExcelCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
  assert.equal(safeExcelCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(safeExcelCell('-100'), "'-100");
  assert.equal(safeExcelCell('@IMPORTXML()'), "'@IMPORTXML()");
  assert.equal(safeExcelCell('\tTAB'), "'\tTAB");
  assert.equal(safeExcelCell('51K-888.88'), '51K-888.88');
  assert.equal(safeExcelCell('2680000000'), '2680000000');
});

test('PermissionGuard checks live database roles rather than stale JWT super-admin claim', async () => {
  const handler = () => {};
  RequirePermissions('plates.delete')(handler);

  const mockContext = (userPrincipal: Principal) => ({
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => ({ principal: userPrincipal }),
    }),
  });

  // Case 1: Demoted user whose JWT still lists super-admin, but DB role is viewer with empty permissions
  const demotedDb = {
    userRole: { findMany: async () => [{ roleId: 'role-viewer', role: { slug: 'viewer' } }] },
    rolePermission: { findMany: async () => [] },
  };
  const guardDemoted = new PermissionGuard(demotedDb as never, {} as never);
  await assert.rejects(
    () => guardDemoted.canActivate(mockContext({ id: 'u1', email: 'demoted@kbs.local', roles: ['super-admin'] }) as never),
    ForbiddenException,
  );

  // Case 2: Live super-admin in DB succeeds even if JWT roles array is minimal
  const liveSuperDb = {
    userRole: { findMany: async () => [{ roleId: 'role-sa', role: { slug: 'super-admin' } }] },
    rolePermission: { findMany: async () => [] },
  };
  const guardLive = new PermissionGuard(liveSuperDb as never, {} as never);
  const allowed = await guardLive.canActivate(mockContext({ id: 'u2', email: 'sa@kbs.local', roles: [] }) as never);
  assert.equal(allowed, true);
});

test('AdminService.createTransaction enforces legalVerified, reserves plate atomically, and rejects locked plates', async () => {
  let invalidated = 0;
  let updatedPlateWhere: unknown = null;
  let createdTxData: unknown = null;

  const mockDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        licensePlate: {
          findFirst: async () => ({ id: 'p1', status: 'AVAILABLE', published: true }),
          updateMany: async (args: unknown) => {
            updatedPlateWhere = args;
            return { count: 1 };
          },
        },
        customer: { findUnique: async () => ({ id: 'c1', name: 'Nguyen Van A' }) },
        transaction: {
          count: async () => 0,
          create: async (args: { data: Record<string, unknown> }) => {
            createdTxData = args.data;
            return { id: 'tx1', ...args.data };
          },
        },
        transactionHistory: { create: async () => ({}) },
        plateStatusHistory: { create: async () => ({}) },
        activityLog: { create: async () => ({}) },
      }),
  };

  const svc = new AdminService(mockDb as never, { invalidateCatalog: async () => { invalidated++; } } as never);

  await assert.rejects(
    () => svc.createTransaction({ plateId: 'p1', customerId: 'c1', salePrice: '50000000', legalVerified: false, verificationNote: 'Hop le roi nhe' }, principal),
    BadRequestException,
  );

  const tx = await svc.createTransaction(
    { plateId: 'p1', customerId: 'c1', salePrice: '50000000', legalVerified: true, verificationNote: 'Da xac minh giay to goc' },
    principal,
  );
  assert.equal(tx.status, 'DRAFT');
  assert.equal((createdTxData as { remainingAmount: string }).remainingAmount, '50000000');
  assert.equal((createdTxData as { wasPublished: boolean }).wasPublished, true);
  assert.ok(updatedPlateWhere);
  assert.equal(invalidated, 1);

  const busyDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        licensePlate: { findFirst: async () => null },
      }),
  };
  const busySvc = new AdminService(busyDb as never, { invalidateCatalog: async () => {} } as never);
  await assert.rejects(
    () => busySvc.createTransaction({ plateId: 'p1', customerId: 'c1', salePrice: '50000000', legalVerified: true, verificationNote: 'Da xac minh giay to goc' }, principal),
    ConflictException,
  );
});

test('AdminService.updateTransaction rejects illegal state transitions and syncs plate status on COMPLETED / CANCELLED', async () => {
  const plateUpdates: Record<string, unknown>[] = [];
  const history: Record<string, unknown>[] = [];
  let currentStatus = 'IN_PROGRESS';
  let paidAmount = '90';
  let plateAvailable = true;
  let restoredStatus: string | undefined;

  const mockDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        transaction: {
          findUnique: async () => ({
            id: 'tx1',
            reference: 'KBS-TEST',
            status: currentStatus,
            legalVerified: true,
            paidAmount,
            salePrice: '100',
            plateId: 'p1',
            wasPublished: true,
            plate: { status: currentStatus === 'IN_PROGRESS' ? 'TRANSACTING' : currentStatus === 'CANCELLED' ? 'AVAILABLE' : 'RESERVED', published: true },
          }),
          update: async ({ data }: { data: Record<string, unknown> }) => ({ id: 'tx1', status: data.status }),
          count: async () => 0,
          updateMany: async ({ data }: { data: { status: string } }) => {
            restoredStatus = data.status;
            return { count: 1 };
          },
          findUniqueOrThrow: async () => ({ id: 'tx1', status: restoredStatus }),
        },
        transactionHistory: {
          create: async ({ data }: { data: Record<string, unknown> }) => history.push(data),
          findFirst: async () => ({ fromStatus: 'IN_PROGRESS' }),
        },
        licensePlate: {
          updateMany: async ({ data }: { data: Record<string, unknown> }) => {
            if (!plateAvailable) return { count: 0 };
            plateUpdates.push(data);
            return { count: 1 };
          },
          update: async ({ data }: { data: Record<string, unknown> }) => {
            plateUpdates.push(data);
            return data;
          },
        },
        plateStatusHistory: { create: async () => ({}) },
        activityLog: { create: async () => ({}) },
      }),
  };

  let invalidated = 0;
  const svc = new AdminService(mockDb as never, { invalidateCatalog: async () => { invalidated++; } } as never);

  // IN_PROGRESS -> DEPOSITED is invalid
  await assert.rejects(() => svc.updateTransaction('tx1', { status: 'DEPOSITED' }, principal), ConflictException);

  // IN_PROGRESS -> COMPLETED marks plate SOLD + unpublished
  await assert.rejects(() => svc.updateTransaction('tx1', { status: 'COMPLETED' }, principal), BadRequestException);
  paidAmount = '100';
  const completed = await svc.updateTransaction('tx1', { status: 'COMPLETED' }, principal);
  assert.equal(completed.status, 'COMPLETED');
  assert.deepEqual(plateUpdates[0], { status: 'SOLD', published: false });

  // DRAFT -> CANCELLED restores plate AVAILABLE + original wasPublished
  currentStatus = 'DRAFT';
  await assert.rejects(() => svc.updateTransaction('tx1', { status: 'CANCELLED', note: '  ' }, principal), BadRequestException);
  await assert.rejects(() => svc.updateTransaction('tx1', { status: 'DEPOSITED' }, principal), ConflictException);
  const cancelled = await svc.updateTransaction('tx1', { status: 'CANCELLED', note: '  Khách đổi biển  ' }, principal);
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(history.at(-1)?.note, 'Khách đổi biển');
  assert.deepEqual(plateUpdates[1], { status: 'AVAILABLE', published: true });
  assert.equal(invalidated, 2);

  currentStatus = 'CANCELLED';
  plateAvailable = false;
  await assert.rejects(() => svc.updateTransaction('tx1', { status: 'RESTORE' }, principal), ConflictException);
  assert.equal(invalidated, 2);
  plateAvailable = true;
  const restored = await svc.updateTransaction('tx1', { status: 'RESTORE' }, principal);
  assert.equal(restored.status, 'IN_PROGRESS');
  assert.equal(history.at(-1)?.fromStatus, 'CANCELLED');
  assert.deepEqual(plateUpdates[2], { status: 'TRANSACTING', published: false });
});

test('AdminService.updatePlate preserves manual categories when autoClassify is false and blocks locked plates', async () => {
  let lastUpdateArgs: Record<string, unknown> | undefined;

  const mockDb = {
    licensePlate: {
      findFirst: async () => ({
        id: 'p1',
        number: '51K-888.88',
        normalizedNumber: '51K88888',
        provinceCode: '51',
        province: 'TP. Ho Chi Minh',
        vehicleType: 'CAR',
        price: '100000000',
        status: 'AVAILABLE',
        published: true,
        vip: false,
        featured: false,
      }),
    },
    transaction: { count: async () => 0 },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        licensePlate: {
          update: async (args: { data: Record<string, unknown> }) => {
            lastUpdateArgs = args.data;
            return { id: 'p1', ...args.data };
          },
        },
        platePriceHistory: { create: async () => ({}) },
        plateStatusHistory: { create: async () => ({}) },
        activityLog: { create: async () => ({}) },
      }),
  };

  const svc = new AdminService(mockDb as never, { invalidateCatalog: async () => {} } as never);
  await svc.updatePlate(
    'p1',
    {
      number: '51K-888.88',
      provinceCode: '51',
      province: 'TP. Ho Chi Minh',
      vehicleType: 'CAR',
      price: '100000000',
      autoClassify: false,
    },
    principal,
  );
  // No categories deletion/recreation when plate number is unchanged & autoClassify=false & categoryIds omitted
  assert.equal(lastUpdateArgs?.categories, undefined);
  assert.equal('descriptionHtml' in (lastUpdateArgs ?? {}), false);

  await svc.updatePlate(
    'p1',
    {
      number: '51K-888.88',
      provinceCode: '51',
      province: 'TP. Ho Chi Minh',
      vehicleType: 'CAR',
      price: '100000000',
      categoryIds: ['custom-cat-1'],
      descriptionHtml: '<h2>Thông tin biển</h2><p><strong>Đã xác minh</strong></p><script>alert(1)</script>',
      autoClassify: false,
    },
    principal,
  );
  assert.deepEqual(lastUpdateArgs?.categories, {
    deleteMany: {},
    create: [{ categoryId: 'custom-cat-1' }],
  });
  assert.equal(lastUpdateArgs?.descriptionHtml, '<h2>Thông tin biển</h2><p><strong>Đã xác minh</strong></p>');
  assert.equal(lastUpdateArgs?.description, 'Thông tin biển Đã xác minh');

  // Locked plate blocks status change
  const lockedDb = {
    ...mockDb,
    transaction: { count: async () => 1 },
  };
  const lockedSvc = new AdminService(lockedDb as never, { invalidateCatalog: async () => {} } as never);
  await assert.rejects(
    () =>
      lockedSvc.updatePlate(
        'p1',
        { number: '51K-888.88', provinceCode: '51', province: 'TP. Ho Chi Minh', vehicleType: 'CAR', price: '100000000', status: 'SOLD' },
        principal,
      ),
    ConflictException,
  );
});

test('AdminService.softDeletePlate blocks plates with existing transactions and soft-deletes clean plates', async () => {
  let invalidated = 0;
  let transactionCount = 2;
  const writes: string[] = [];
  const tx = {
    licensePlate: {
      findFirst: async () => ({ id: 'p2', number: '51K-999.99', status: 'AVAILABLE' }),
      updateMany: async () => ({ count: 1 }),
    },
    transaction: { count: async () => transactionCount },
    activityLog: { create: async () => { writes.push('audit'); } },
    plateStatusHistory: { create: async () => { writes.push('status'); } },
    plateListing: { findMany: async () => [] },
  };
  const db = { $transaction: async (work: (client: typeof tx) => Promise<unknown>) => work(tx) };
  const service = new AdminService(db as never, { invalidateCatalog: async () => { invalidated++; } } as never);
  await assert.rejects(() => service.softDeletePlate('p2', principal), ConflictException);
  assert.deepEqual(writes, []);
  assert.equal(invalidated, 0);

  transactionCount = 0;
  const res = await service.softDeletePlate('p2', principal);
  assert.equal(res.ok, true);
  assert.deepEqual(writes, ['status', 'audit']);
  assert.equal(invalidated, 1);
});

test('admin inventory batch DTOs reject malformed, duplicate and oversized requests', async () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const validate = (method: 'bulkUpdate' | 'batchEdit', body: unknown) =>
    pipe.transform(body, {
      type: 'body',
      metatype: method === 'bulkUpdate' ? BulkPlateDto : EditPlateBatchDto,
    });

  for (const body of [
    { ids: ['p1', 'p1'], price: '10' },
    { ids: ['p1'], price: '-10' },
    { ids: ['p1'], published: 'false' },
    { ids: ['p1'], status: 'UNKNOWN' },
    { ids: Array.from({ length: 101 }, (_, i) => String(i)), vip: true },
  ]) await assert.rejects(() => validate('bulkUpdate', body), BadRequestException);

  for (const body of [
    { rows: [null] },
    { rows: [{ id: 'p1', price: null }] },
    { rows: [{ id: 'p1', vip: true }, { id: 'p1', vip: false }] },
  ]) await assert.rejects(() => validate('batchEdit', body), BadRequestException);

  const accepted = await validate('batchEdit', { rows: [{ id: 'p1', price: '0', published: false }] });
  assert.equal(accepted.rows[0].price, '0');
  assert.equal(accepted.rows[0].published, false);
});

test('bulk inventory changes write histories and suppress cache invalidation on a conflicting write', async () => {
  const calls: string[] = [];
  let changed = 1;
  const plate = { id: 'p1', updatedAt: new Date(), status: 'AVAILABLE', number: '51K-999.99', price: '10', published: true };
  const tx = {
    licensePlate: {
      findFirst: async () => plate,
      updateMany: async ({ where }: { where: { updatedAt: Date; deletedAt: null } }) => {
        assert.equal(where.updatedAt, plate.updatedAt);
        assert.equal(where.deletedAt, null);
        return { count: changed };
      },
    },
    transaction: { count: async () => 0 },
    platePriceHistory: { create: async () => { calls.push('price'); } },
    plateStatusHistory: { create: async () => { calls.push('status'); } },
    plateListing: { findMany: async () => { calls.push('listings'); return []; } },
    activityLog: { create: async () => { calls.push('audit'); } },
  };
  const db = { $transaction: async (work: (client: typeof tx) => Promise<unknown>) => work(tx) };
  const service = new AdminService(db as never, { invalidateCatalog: async () => { calls.push('cache'); } } as never);
  const input = { ids: ['p1'], status: 'HIDDEN' as const, price: '20' };
  assert.deepEqual(await service.bulkUpdatePlates(input, principal), { updated: 1 });
  assert.deepEqual(calls, ['price', 'status', 'listings', 'audit', 'cache']);

  calls.length = 0;
  changed = 0;
  await assert.rejects(() => service.bulkUpdatePlates(input, principal), ConflictException);
  assert.deepEqual(calls, []);
});

test('marking an admin notification read scopes the update to visible notifications', async () => {
  const db = {
    userRole: { findMany: async () => [{ role: { slug: 'super-admin', rolePermissions: [] } }] },
    notification: {
      update: async ({ where }: { where: { id: string; OR: unknown[] } }) => {
        assert.deepEqual(where.OR, [{ userId: null }, { userId: principal.id }]);
        if (where.id === 'own') return { id: 'own', read: true };
        throw { code: 'P2025' };
      },
    },
  };
  const service = new AdminOpsService(db as never, {} as never);
  assert.deepEqual(await service.markNotificationRead('own', principal.id), { id: 'own', read: true });
  await assert.rejects(() => service.markNotificationRead('other', principal.id), NotFoundException);
});

test('order notifications are available to staff without general notification access, but not customers', async () => {
  const db = {
    userRole: { findMany: async ({ where }: { where: { userId: string; role: unknown } }) => {
      assert.deepEqual(where.role, { slug: { not: 'customer' } });
      return where.userId === 'staff' ? [{ role: { slug: 'content', rolePermissions: [] } }] : [];
    } },
    notification: {
      findMany: async ({ where }: { where: unknown }) => {
        assert.deepEqual(where, { userId: 'staff', type: 'CART_REQUEST' });
        return [];
      },
      updateMany: async ({ where }: { where: unknown }) => {
        assert.deepEqual(where, { userId: 'staff', type: 'CART_REQUEST', read: false });
        return { count: 1 };
      },
    },
  };
  const service = new AdminOpsService(db as never, {} as never);
  assert.deepEqual(await service.notifications('staff'), []);
  assert.deepEqual(await service.markAllNotificationsRead('staff'), { count: 1 });
  await assert.rejects(() => service.notifications('customer'), ForbiddenException);
});

test('an order notification is quiet once all requests in its cart batch have been handled', async () => {
  const notices = [
    { id: 'handled', type: 'CART_REQUEST', title: 'Giỏ hàng (REQ-00000001)', read: false },
    { id: 'pending', type: 'CART_REQUEST', title: 'Giỏ hàng (REQ-00000002)', read: false },
  ];
  const db = {
    userRole: { findMany: async () => [{ role: { slug: 'content', rolePermissions: [] } }] },
    notification: { findMany: async () => notices },
    consultationRequest: { findMany: async () => [
      { message: '[REQ-00000001] Giỏ hàng', status: 'CONTACTED' },
      { message: '[REQ-00000001] Giỏ hàng', status: 'CLOSED' },
      { message: '[REQ-00000001] Giỏ hàng', status: 'SPAM' },
      { message: '[REQ-00000002] Giỏ hàng', status: 'CLOSED' },
      { message: '[REQ-00000002] Giỏ hàng', status: 'NEW' },
    ] },
  };
  const service = new AdminOpsService(db as never, {} as never);
  const result = await service.notifications('staff');
  assert.deepEqual(result.map(notice => [notice.id, notice.read]), [['handled', true], ['pending', false]]);
});

test('AdminOpsService enforces closed-tx deposit guard, DRAFT->DEPOSITED auto transition, and refund caps/idempotency', async () => {
  let txUpdateData: Record<string, unknown> | undefined;
  let historyCreated: Record<string, unknown> | undefined;
  let processedAmount: string | null = null;
  let refundTransactionStatus = 'DEPOSITED';
  let releasedPlates = 0;

  const opsDb = {
    transaction: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === 'tx-closed'
          ? { id: 'tx-closed', status: 'COMPLETED', paidAmount: '1000000', refunds: [] }
          : { id: 'tx-open', status: 'DRAFT', paidAmount: '5000000', salePrice: '10000000', refunds: [{ amount: '3000000', status: 'PENDING' }] },
    },
    deposit: {
      findUnique: async () => ({ id: 'dep-1', transactionId: 'tx-open', amount: '2000000', status: 'PENDING' }),
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        deposit: {
          updateMany: async () => ({ count: 1 }),
          findUniqueOrThrow: async () => ({ id: 'dep-1', status: 'VERIFIED' }),
        },
        transaction: {
          findUnique: async () => ({ id: 'tx-open', paidAmount: '5000000', refunds: [{ amount: '3000000', status: 'PENDING' }] }),
          findUniqueOrThrow: async () => ({ id: 'tx-open', status: 'DRAFT', depositAmount: '0', paidAmount: '0', salePrice: '10000000' }),
          updateMany: async ({ data }: { data: Record<string, unknown> }) => {
            txUpdateData = data;
            return { count: 1 };
          },
          update: async ({ data }: { data: Record<string, unknown> }) => data,
        },
        transactionHistory: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            historyCreated = data;
            return data;
          },
        },
        refund: {
          findUnique: async ({ where }: { where: { id: string } }) => ({
            id: where.id,
            status: where.id === 'ref-done' ? 'PROCESSED' : 'PENDING',
            amount: '2000000',
            reason: 'Khach huy',
            transaction: { id: 'tx-open', status: refundTransactionStatus, paidAmount: '5000000', plateId: 'p1', wasPublished: true, reference: 'KBS-1', plate: { status: 'RESERVED' } },
          }),
          aggregate: async () => ({ _sum: { amount: processedAmount } }),
          updateMany: async () => ({ count: 1 }),
          findUniqueOrThrow: async () => ({ id: 'ref-pending', status: 'PROCESSED' }),
        },
        licensePlate: { update: async () => { releasedPlates++; return {}; } },
        plateStatusHistory: { create: async () => ({}) },
        activityLog: { create: async () => ({}) },
      }),
  };

  let invalidated = 0;
  const ops = new AdminOpsService(opsDb as never, { invalidateCatalog: async () => { invalidated++; } } as never);

  // Closed transaction rejects deposit
  await assert.rejects(() => ops.createDeposit('tx-closed', { amount: '1000000' }, principal), BadRequestException);

  // Verifying deposit transitions DRAFT -> DEPOSITED and updates remainingAmount
  const verifiedDep = await ops.verifyDeposit('dep-1', principal);
  assert.equal(verifiedDep.status, 'VERIFIED');
  assert.equal(txUpdateData?.status, 'DEPOSITED');
  assert.equal(txUpdateData?.depositAmount, '2000000');
  assert.equal(txUpdateData?.paidAmount, '2000000');
  assert.equal(txUpdateData?.remainingAmount, '8000000');
  assert.equal(historyCreated?.toStatus, 'DEPOSITED');

  // Zero refund or over-refund rejected
  await assert.rejects(() => ops.createRefund('tx-open', { amount: '0', reason: 'zero' }, principal), BadRequestException);
  await assert.rejects(() => ops.createRefund('tx-open', { amount: '2500000', reason: 'over' }, principal), BadRequestException);

  // Already processed refund rejected
  await assert.rejects(() => ops.processRefund('ref-done', principal), BadRequestException);
  processedAmount = '4000000';
  await assert.rejects(() => ops.processRefund('ref-pending', principal), BadRequestException);
  assert.equal(releasedPlates, 0);
  assert.equal(invalidated, 0);

  // Pending refund succeeds and restores catalog cache
  processedAmount = null;
  const refDone = await ops.processRefund('ref-pending', principal);
  assert.equal(refDone.status, 'PROCESSED');
  assert.equal(invalidated, 1);
  assert.equal(releasedPlates, 1);

  refundTransactionStatus = 'CANCELLED';
  await ops.processRefund('ref-pending', principal);
  assert.equal(releasedPlates, 1);
});

test('admin collection rejects new and pending receipts beyond the sale price', async () => {
  let paidAmount = '195000001';
  const transaction = () => ({ id: 'tx1', status: 'DOCUMENT_REVIEW', salePrice: '145000000', paidAmount, depositAmount: '0' });
  const pending = { id: 'item', transactionId: 'tx1', status: 'PENDING', amount: '100' };
  let balanceWrites = 0;
  const db = {
    transaction: {
      findUnique: async () => transaction(),
      findUniqueOrThrow: async () => transaction(),
      updateMany: async ({ data }: { data: { paidAmount: string; remainingAmount: string } }) => {
        balanceWrites++;
        assert.equal(data.paidAmount, '145000000');
        assert.equal(data.remainingAmount, '0');
        return { count: 1 };
      },
    },
    payment: {
      findUnique: async () => pending,
      findUniqueOrThrow: async () => pending,
      updateMany: async () => ({ count: 1 }),
    },
    deposit: {
      findUnique: async () => pending,
      findUniqueOrThrow: async () => pending,
      updateMany: async () => ({ count: 1 }),
    },
    activityLog: { create: async () => undefined },
    $transaction: async (work: (tx: unknown) => Promise<unknown>): Promise<unknown> => work(db),
  };
  const service = new AdminOpsService(db as never, {} as never);
  await assert.rejects(() => service.createPayment('tx1', { amount: '1' }, principal), ConflictException);
  await assert.rejects(() => service.createDeposit('tx1', { amount: '1' }, principal), ConflictException);
  await assert.rejects(() => service.verifyPayment('item', principal), ConflictException);
  paidAmount = '144999950';
  await assert.rejects(() => service.verifyDeposit('item', principal), ConflictException);
  assert.equal(balanceWrites, 0);
  paidAmount = '144999900';
  await service.verifyPayment('item', principal);
  assert.equal(balanceWrites, 1);
});

test('admin plate editor rejects a stale form before any write', async () => {
  const db = {
    licensePlate: { findFirst: async () => ({ updatedAt: new Date('2026-12-01T05:01:00Z') }) },
    $transaction: () => assert.fail('A stale edit must not start a write transaction'),
  };
  const service = new AdminService(db as never, {} as never);
  await assert.rejects(() => service.updatePlate('p1', {
    number: '51K-888.88', provinceCode: '51', province: 'Hồ Chí Minh',
    vehicleType: 'CAR', price: '10000000', expectedUpdatedAt: '2026-12-01T05:00:00Z',
  }, principal), ConflictException);
});

test('admin inventory searches normalized plate numbers and breaks timestamp ties', async () => {
  const db = {
    licensePlate: {
      findMany: async (query: { where: { OR: unknown[] }; orderBy: unknown; skip: number }) => {
        assert.ok(query.where.OR.some(item => JSON.stringify(item) === '{"normalizedNumber":{"contains":"51K88888"}}'));
        assert.deepEqual(query.orderBy, [{ updatedAt: 'desc' }, { id: 'desc' }]);
        assert.equal(query.skip, 25);
        return [];
      },
      count: async () => 30,
    },
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
  };
  const admin = new AdminService(db as never, {} as never);
  assert.deepEqual(await admin.listPlates({ q: ' 51K 888.88 ', page: 2, limit: 25 }), { items: [], total: 30, page: 2, pages: 2 });
});

test('inventory uses a stable tie-breaker for equal prices across pages', async () => {
  const db = {
    licensePlate: {
      findMany: async (args: { orderBy: unknown; skip: number }) => {
        assert.deepEqual(args.orderBy, [{ price: 'asc' }, { id: 'asc' }]);
        assert.equal(args.skip, 12);
        return [];
      },
      count: async () => 12,
    },
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
  };
  const cache = { key: async () => 'inventory', get: async () => undefined, set: async () => {} };
  const service = new PlatesService(db as never, cache as never);
  await service.list({ page: 2, limit: 12, sort: 'price_asc' });
});

test('PlatesService.svg supports SOLD plates while hiding HIDDEN plates, and recordPublicView increments counters', async () => {
  let txOps = 0;
  const db = {
    licensePlate: {
      findFirst: async ({ where }: { where: { slug: string } }) =>
        where.slug === 'hidden-plate'
          ? null
          : { id: 'p-sold', number: '30K-686.86', province: 'Ha Noi', vehicleType: 'CAR' },
      update: (args: unknown) => args,
    },
    plateView: { create: (args: unknown) => args },
    $transaction: async (ops: unknown[]) => {
      txOps = ops.length;
      return ops;
    },
  };

  const svc = new PlatesService(db as never, {} as never);
  const svg = await svc.svg('30k-30k68686');
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('30K-686.86'));

  await assert.rejects(() => svc.svg('hidden-plate'), NotFoundException);

  const viewRes = await svc.recordPublicView('30k-30k68686', '127.0.0.1:Mozilla/5.0');
  assert.equal(viewRes.ok, true);
  assert.equal(txOps, 2);
});
