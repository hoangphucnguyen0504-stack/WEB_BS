import test from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { AccountService } from './account';
import { AdminService } from './admin';
import { CartService, evaluateCartAvailability } from './cart';

test('evaluateCartAvailability accurately classifies AVAILABLE, LOCKED, SOLD, CONSULTING, and HIDDEN plates', () => {
  assert.equal(
    evaluateCartAvailability({ status: 'AVAILABLE', published: true, deletedAt: null, activeTxCount: 0 }).available,
    true,
  );
  assert.equal(
    evaluateCartAvailability({ status: 'AVAILABLE', published: true, deletedAt: null, activeTxCount: 1 }).reasonCode,
    'LOCKED',
  );
  assert.equal(
    evaluateCartAvailability({ status: 'RESERVED', published: false, deletedAt: null, activeTxCount: 0 }).reasonCode,
    'LOCKED',
  );
  assert.equal(
    evaluateCartAvailability({ status: 'SOLD', published: false, deletedAt: null, activeTxCount: 0 }).reasonCode,
    'SOLD',
  );
  assert.equal(
    evaluateCartAvailability({ status: 'CONSULTING', published: true, deletedAt: null, activeTxCount: 0 }).reasonCode,
    'CONSULTING',
  );
  assert.equal(
    evaluateCartAvailability({ status: 'AVAILABLE', published: true, deletedAt: new Date(), activeTxCount: 0 }).reasonCode,
    'HIDDEN',
  );
});

test('CartService.resolveGuest detects live price drift, unavailable plates, and sums only selected available items', async () => {
  const mockDb = {
    licensePlate: {
      findMany: async () => [
        {
          id: 'p1',
          slug: '51-51k88888',
          sku: 'KBS-1',
          number: '51K-888.88',
          province: 'TP. Ho Chi Minh',
          vehicleType: 'CAR',
          price: '250000000', // changed from 200M
          originalPrice: null,
          status: 'AVAILABLE',
          published: true,
          vip: true,
          deletedAt: null,
          categories: [{ category: { name: 'Ngũ quý' } }],
          transactions: [],
        },
        {
          id: 'p2',
          slug: '30-30k68686',
          sku: 'KBS-2',
          number: '30K-686.86',
          province: 'Ha Noi',
          vehicleType: 'CAR',
          price: '120000000',
          originalPrice: null,
          status: 'RESERVED',
          published: false,
          vip: false,
          deletedAt: null,
          categories: [],
          transactions: [{ id: 'tx-other' }],
        },
      ],
    },
  };

  const svc = new CartService(mockDb as never, {} as never);
  const snapshot = await svc.resolveGuest({
    items: [
      { slug: '51-51k88888', addedPrice: '200000000', selected: true },
      { slug: '30-30k68686', addedPrice: '120000000', selected: true },
      { slug: '51-51k88888', addedPrice: '200000000', selected: true }, // duplicate guest entry ignored
    ],
  });

  assert.equal(snapshot.count, 2);
  assert.equal(snapshot.availableCount, 1);
  assert.equal(snapshot.unavailableCount, 1);
  assert.equal(snapshot.selectedCount, 1);
  assert.equal(snapshot.priceChangedCount, 1);
  assert.equal(snapshot.selectedTotal, '250000000');
  assert.equal(snapshot.items[0].priceChanged, true);
  assert.equal(snapshot.items[1].available, false);
  assert.equal(snapshot.items[1].reasonCode, 'LOCKED');
});

test('CartService.addItem prevents duplicates and rejects already locked/sold plates', async () => {
  let createdCount = 0;
  let existingRow: unknown = null;

  const mockDb = {
    licensePlate: {
      findFirst: async ({ where }: { where: { slug: string } }) =>
        where.slug === 'locked-slug'
          ? { id: 'p-locked', number: '30A-999.99', status: 'RESERVED', published: false, deletedAt: null, transactions: [{ id: 'tx1' }], price: '100000000' }
          : { id: 'p1', slug: '51-51k88888', number: '51K-888.88', status: 'AVAILABLE', published: true, deletedAt: null, transactions: [], price: '100000000' },
    },
    cartItem: {
      findUnique: async () => existingRow,
      create: async () => {
        createdCount++;
        existingRow = { id: 'ci-1' };
        return existingRow;
      },
      findMany: async () => [],
    },
  };

  const svc = new CartService(mockDb as never, {} as never);

  await assert.rejects(() => svc.addItem('u1', { slug: 'locked-slug' }), ConflictException);

  const first = await svc.addItem('u1', { slug: '51-51k88888' });
  assert.equal(first.added, true);
  assert.equal(first.alreadyInCart, false);
  assert.equal(createdCount, 1);

  const second = await svc.addItem('u1', { slug: '51-51k88888' });
  assert.equal(second.added, false);
  assert.equal(second.alreadyInCart, true);
  assert.equal(createdCount, 1);
});

test('CartService.checkout enforces legalAcknowledged, rejects concurrent locks, and links CRM/Consultation/Notification', async () => {
  let plateLocked = false;
  let clearedCartPlateIds: string[] = [];
  let createdConsultationSource = '';
  let notifiedUserIds: string[] = [];
  let createdCustomerActivity = '';
  let linkedCustomer: { id: string; phone: string; userId: string } | null = null;
  let createdCustomers = 0;
  let requestContact: { customerId: string; phone: string } | undefined;

  const mockDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        licensePlate: {
          findMany: async () => [
            {
              id: 'p1',
              slug: '51-51k88888',
              number: '51K-888.88',
              province: 'TP. Ho Chi Minh',
              vehicleType: 'CAR',
              price: '250000000',
              status: plateLocked ? 'RESERVED' : 'AVAILABLE',
              published: !plateLocked,
              deletedAt: null,
              transactions: plateLocked ? [{ id: 'tx-concurrent' }] : [],
            },
          ],
        },
        customer: {
          findUnique: async ({ where }: { where: { userId?: string } }) => where.userId ? linkedCustomer : null,
          create: async ({ data }: { data: { name: string } }) => {
            createdCustomers++;
            return { id: 'cust-1', ...data };
          },
        },
        consultationRequest: {
          create: async ({ data }: { data: { source: string; plateNumber: string; customerId: string; phone: string } }) => {
            createdConsultationSource = data.source;
            requestContact = { customerId: data.customerId, phone: data.phone };
            return { id: 'cr-1', status: 'NEW', createdAt: new Date(), plateNumber: data.plateNumber };
          },
        },
        consultationHistory: { create: async () => ({}) },
        customerActivity: {
          create: async ({ data }: { data: { kind: string } }) => {
            createdCustomerActivity = data.kind;
            return {};
          },
        },
        user: {
          findMany: async ({ where }: { where: unknown }) => {
            assert.deepEqual(where, { status: 'ACTIVE', roles: { some: { role: { slug: { not: 'customer' } } } } });
            return [{ id: 'manager' }, { id: 'content' }];
          },
        },
        notification: {
          createMany: async ({ data }: { data: { userId: string; type: string }[] }) => {
            assert.ok(data.every(notice => notice.type === 'CART_REQUEST'));
            notifiedUserIds = data.map(notice => notice.userId);
          },
        },
        cartItem: {
          deleteMany: async ({ where }: { where: { plateId: { in: string[] } } }) => {
            clearedCartPlateIds = where.plateId.in;
            return { count: 1 };
          },
        },
        activityLog: { create: async () => ({}) },
      }),
  };

  const svc = new CartService(mockDb as never, {} as never);
  const userPrincipal = { id: 'user-1', email: 'buyer@kbs.local', roles: ['customer'] };

  await assert.rejects(
    () =>
      svc.checkout(
        {
          slugs: ['51-51k88888'],
          intent: 'HOLD_REQUEST',
          name: 'Nguyen Van A',
          phone: '0901234567',
          legalAcknowledged: false,
        },
        userPrincipal,
      ),
    BadRequestException,
  );

  // Concurrent customer holds plate first -> blocks checkout
  plateLocked = true;
  await assert.rejects(
    () =>
      svc.checkout(
        {
          slugs: ['51-51k88888'],
          intent: 'HOLD_REQUEST',
          name: 'Nguyen Van A',
          phone: '0901234567',
          legalAcknowledged: true,
        },
        userPrincipal,
      ),
    ConflictException,
  );

  // Available plate creates ConsultationRequest + Customer + removes cart item
  plateLocked = false;
  const res = await svc.checkout(
    {
      slugs: ['51-51k88888'],
      intent: 'HOLD_REQUEST',
      name: 'Nguyen Van A',
      phone: '0901 234 567',
      legalAcknowledged: true,
    },
    userPrincipal,
  );
  assert.equal(res.count, 1);
  assert.equal(createdConsultationSource, 'CART_HOLD_REQUEST');
  assert.equal(createdCustomerActivity, 'cart_checkout');
  assert.deepEqual(notifiedUserIds, ['manager', 'content']);
  assert.deepEqual(clearedCartPlateIds, ['p1']);
  assert.equal(createdCustomers, 1);

  linkedCustomer = { id: 'cust-linked', phone: '0901234567', userId: userPrincipal.id };
  await svc.checkout({
    slugs: ['51-51k88888'],
    intent: 'HOLD_REQUEST',
    name: 'Nguyen Van A',
    phone: '0912345678',
    legalAcknowledged: true,
  }, userPrincipal);
  assert.equal(createdCustomers, 1);
  assert.deepEqual(requestContact, { customerId: 'cust-linked', phone: '0912345678' });
});

test('AdminService.createTransaction links consultationId and blocks duplicate active transaction on same plate', async () => {
  let consultationUpdatedStatus = '';
  let linkedConsultationId: string | undefined;

  const mockDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        licensePlate: {
          findFirst: async () => ({ id: 'p1', status: 'AVAILABLE', published: true }),
          updateMany: async () => ({ count: 1 }),
        },
        transaction: {
          count: async () => 0,
          create: async ({ data }: { data: { consultationId?: string } }) => {
            linkedConsultationId = data.consultationId;
            return { id: 'tx-1', reference: 'KBS-123456', ...data };
          },
        },
        customer: { findUnique: async () => ({ id: 'cust-1', name: 'Buyer' }) },
        transactionHistory: { create: async () => ({}) },
        plateStatusHistory: { create: async () => ({}) },
        consultationRequest: {
          findUnique: async () => ({ id: 'cr-1', status: 'NEW' }),
          update: async ({ data }: { data: { status: string } }) => {
            consultationUpdatedStatus = data.status;
            return {};
          },
        },
        consultationHistory: { create: async () => ({}) },
        activityLog: { create: async () => ({}) },
      }),
  };

  const adminSvc = new AdminService(mockDb as never, { invalidateCatalog: async () => {} } as never);
  await adminSvc.createTransaction(
    {
      plateId: 'p1',
      customerId: 'cust-1',
      consultationId: 'cr-1',
      salePrice: '250000000',
      legalVerified: true,
      verificationNote: 'Ho so nguon goc day du hop le',
    },
    { id: 'admin-1', email: 'admin@kbs.local', roles: ['super-admin'] },
  );
  assert.equal(linkedConsultationId, 'cr-1');
  assert.equal(consultationUpdatedStatus, 'QUALIFIED');

  // Second concurrent transaction blocked by activeTxCount > 0 guard
  const busyDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        licensePlate: { findFirst: async () => ({ id: 'p1', status: 'AVAILABLE', published: true }) },
        transaction: { count: async () => 1 },
      }),
  };
  const busyAdmin = new AdminService(busyDb as never, { invalidateCatalog: async () => {} } as never);
  await assert.rejects(
    () =>
      busyAdmin.createTransaction(
        {
          plateId: 'p1',
          customerId: 'cust-2',
          salePrice: '250000000',
          legalVerified: true,
          verificationNote: 'Ho so hop le thu 2',
        },
        { id: 'admin-1', email: 'admin@kbs.local', roles: ['super-admin'] },
      ),
    ConflictException,
  );
});

test('AccountService.submitCustomerPayment requires legalVerified and creates PENDING proof awaiting Admin confirmation', async () => {
  let createdStatus = '';
  const mockDb = {
    customer: { findUnique: async () => ({ id: 'cust-1', name: 'Buyer', phone: '0901234567' }) },
    transaction: {
      findFirst: async ({ where }: { where: { id: string } }) =>
        where.id === 'tx-unverified'
          ? { id: 'tx-unverified', legalVerified: false, status: 'DRAFT', plate: { number: '51K-888.88' } }
          : { id: 'tx-verified', reference: 'KBS-V1', legalVerified: true, status: 'DRAFT', plate: { number: '51K-888.88' } },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        deposit: {
          create: async ({ data }: { data: { status: string } }) => {
            createdStatus = data.status;
            return { id: 'dep-pending', ...data };
          },
        },
        notification: { create: async () => ({}) },
        activityLog: { create: async () => ({}) },
      }),
  };

  const acc = new AccountService(mockDb as never);

  await assert.rejects(
    () => acc.submitCustomerPayment('user-1', 'tx-unverified', { kind: 'DEPOSIT', amount: '25000000' }),
    BadRequestException,
  );

  const dep = await acc.submitCustomerPayment('user-1', 'tx-verified', { kind: 'DEPOSIT', amount: '25000000', method: 'BANK_TRANSFER' });
  assert.equal(createdStatus, 'PENDING');
  assert.equal((dep as { status: string }).status, 'PENDING');
});
