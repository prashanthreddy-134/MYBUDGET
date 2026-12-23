
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  sessionFindUnique: vi.fn(),

  accountFindMany: vi.fn(),
  accountFindFirst: vi.fn(),
  accountCreate: vi.fn(),
  accountUpdate: vi.fn(),

  transactionCount: vi.fn(),
  transactionFindMany: vi.fn(),

  categoryFindMany: vi.fn(),
  categoryCreate: vi.fn(),
  categoryCreateMany: vi.fn(),

  prismaTransaction: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    session: {
      findUnique: mocks.sessionFindUnique,
    },
    account: {
      findMany: mocks.accountFindMany,
      findFirst: mocks.accountFindFirst,
      create: mocks.accountCreate,
      update: mocks.accountUpdate,
    },
    transaction: {
      count: mocks.transactionCount,
      findMany: mocks.transactionFindMany,
    },
    category: {
      findMany: mocks.categoryFindMany,
      create: mocks.categoryCreate,
      createMany: mocks.categoryCreateMany,
    },
    $transaction: mocks.prismaTransaction,
  },
}));

import { app } from '../app.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ACCOUNT_ID = '33333333-3333-4333-8333-333333333333';

const TEST_TOKEN = 'finance-test-session-token-123456789';

const TOKEN_HASH = createHash('sha256')
  .update(TEST_TOKEN)
  .digest('hex');

const COOKIE = `mybudget_session=${TEST_TOKEN}`;

function makeAccount(overrides: Record<string, unknown> = {}) {
  return {
    id: ACCOUNT_ID,
    userId: USER_ID,
    name: 'Savings Account',
    type: 'BANK',
    currency: 'INR',
    openingBalanceMinor: 100000n,
    isActive: true,
    notes: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('Finance API routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.sessionFindUnique.mockResolvedValue({
      userId: USER_ID,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      revokedAt: null,
      user: { isActive: true },
    });

    mocks.accountFindMany.mockResolvedValue([]);
    mocks.accountFindFirst.mockResolvedValue(null);
    mocks.accountCreate.mockResolvedValue(makeAccount());
    mocks.accountUpdate.mockResolvedValue(makeAccount());

    mocks.transactionCount.mockResolvedValue(0);
    mocks.transactionFindMany.mockResolvedValue([]);

    mocks.categoryFindMany.mockResolvedValue([]);
    mocks.categoryCreateMany.mockResolvedValue({ count: 19 });
    mocks.categoryCreate.mockResolvedValue({
      id: '44444444-4444-4444-8444-444444444444',
      userId: USER_ID,
      name: 'Food',
      kind: 'EXPENSE',
      color: null,
      icon: null,
      isArchived: false,
    });

    mocks.prismaTransaction.mockImplementation(
      async (operations: Promise<unknown>[]) => Promise.all(operations),
    );
  });

  // FIXED: attach cookie after the HTTP method.
  function authenticated() {
    return {
      get: (path: string) =>
        request(app).get(path).set('Cookie', COOKIE),

      post: (path: string) =>
        request(app).post(path).set('Cookie', COOKIE),

      patch: (path: string) =>
        request(app).patch(path).set('Cookie', COOKIE),
    };
  }

  it('uses the hashed session token to authenticate finance requests', async () => {
    const response = await authenticated().get('/api/finance/accounts');

    expect(response.status).toBe(200);

    expect(mocks.sessionFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tokenHash: TOKEN_HASH },
      }),
    );
  });

  describe('Accounts', () => {
    it('lists only the authenticated user active accounts by default', async () => {
      mocks.accountFindMany.mockResolvedValue([
        makeAccount(),
      ]);

      const response = await authenticated()
        .get('/api/finance/accounts');

      expect(response.status).toBe(200);
      expect(response.body.count).toBe(1);
      expect(response.body.accounts[0].openingBalanceMinor).toBe('100000');

      expect(mocks.accountFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: USER_ID,
            isActive: true,
          },
        }),
      );
    });

    it('includes archived accounts only when requested', async () => {
      await authenticated()
        .get('/api/finance/accounts?includeArchived=true');

      expect(mocks.accountFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: USER_ID },
        }),
      );
    });

    it('rejects invalid account creation input', async () => {
      const response = await authenticated()
        .post('/api/finance/accounts')
        .send({
          name: '',
          currency: 'invalid',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(mocks.accountCreate).not.toHaveBeenCalled();
    });

    it('creates an account and converts opening balance to BigInt', async () => {
      const response = await authenticated()
        .post('/api/finance/accounts')
        .send({
          name: 'Savings Account',
          type: 'BANK',
          currency: 'INR',
          openingBalanceMinor: '100000',
        });

      expect(response.status).toBe(201);
      expect(response.body.account.openingBalanceMinor).toBe('100000');

      expect(mocks.accountCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: USER_ID,
            name: 'Savings Account',
            openingBalanceMinor: 100000n,
          }),
        }),
      );
    });

    it('rejects malformed account IDs', async () => {
      const response = await authenticated()
        .get('/api/finance/accounts/not-a-uuid');

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_ACCOUNT_ID');
      expect(mocks.accountFindFirst).not.toHaveBeenCalled();
    });

    it('does not return accounts belonging to another user', async () => {
      mocks.accountFindFirst.mockResolvedValue(null);

      const response = await authenticated()
        .get(`/api/finance/accounts/${OTHER_ACCOUNT_ID}`);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('ACCOUNT_NOT_FOUND');

      expect(mocks.accountFindFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: OTHER_ACCOUNT_ID,
            userId: USER_ID,
          },
        }),
      );
    });

    it('rejects empty account updates', async () => {
      const response = await authenticated()
        .patch(`/api/finance/accounts/${ACCOUNT_ID}`)
        .send({});

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(mocks.accountUpdate).not.toHaveBeenCalled();
    });

    it('prevents changing opening balance after transactions exist', async () => {
      mocks.accountFindFirst.mockResolvedValue(makeAccount());
      mocks.transactionCount.mockResolvedValue(1);

      const response = await authenticated()
        .patch(`/api/finance/accounts/${ACCOUNT_ID}`)
        .send({
          openingBalanceMinor: '200000',
        });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('OPENING_BALANCE_LOCKED');
      expect(mocks.accountUpdate).not.toHaveBeenCalled();
    });

    it('allows changing opening balance when no transactions exist', async () => {
      mocks.accountFindFirst.mockResolvedValue(makeAccount());
      mocks.transactionCount.mockResolvedValue(0);

      mocks.accountUpdate.mockResolvedValue(
        makeAccount({ openingBalanceMinor: 200000n }),
      );

      const response = await authenticated()
        .patch(`/api/finance/accounts/${ACCOUNT_ID}`)
        .send({
          openingBalanceMinor: '200000',
        });

      expect(response.status).toBe(200);
      expect(response.body.account.openingBalanceMinor).toBe('200000');
    });

    it('archives an active account instead of deleting it', async () => {
      mocks.accountFindFirst.mockResolvedValue(makeAccount());

      mocks.accountUpdate.mockResolvedValue(
        makeAccount({ isActive: false }),
      );

      const response = await authenticated()
        .post(`/api/finance/accounts/${ACCOUNT_ID}/archive`);

      expect(response.status).toBe(200);
      expect(response.body.account.isActive).toBe(false);

      expect(mocks.accountUpdate).toHaveBeenCalledWith({
        where: { id: ACCOUNT_ID },
        data: { isActive: false },
      });
    });

    it('rejects archiving an already archived account', async () => {
      mocks.accountFindFirst.mockResolvedValue(
        makeAccount({ isActive: false }),
      );

      const response = await authenticated()
        .post(`/api/finance/accounts/${ACCOUNT_ID}/archive`);

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('ACCOUNT_ALREADY_ARCHIVED');
      expect(mocks.accountUpdate).not.toHaveBeenCalled();
    });

    it('restores an archived account', async () => {
      mocks.accountFindFirst.mockResolvedValue(
        makeAccount({ isActive: false }),
      );

      mocks.accountUpdate.mockResolvedValue(
        makeAccount({ isActive: true }),
      );

      const response = await authenticated()
        .post(`/api/finance/accounts/${ACCOUNT_ID}/restore`);

      expect(response.status).toBe(200);
      expect(response.body.account.isActive).toBe(true);
    });

    it('rejects restoring an already active account', async () => {
      mocks.accountFindFirst.mockResolvedValue(makeAccount());

      const response = await authenticated()
        .post(`/api/finance/accounts/${ACCOUNT_ID}/restore`);

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('ACCOUNT_ALREADY_ACTIVE');
      expect(mocks.accountUpdate).not.toHaveBeenCalled();
    });
  });

  describe('Account transaction history', () => {
    it('rejects invalid pagination parameters', async () => {
      const response = await authenticated()
        .get(`/api/finance/accounts/${ACCOUNT_ID}/transactions?page=0&limit=200`);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_PAGINATION');
      expect(mocks.accountFindFirst).not.toHaveBeenCalled();
    });

    it('returns paginated transactions with BigInt amounts serialized', async () => {
      mocks.accountFindFirst.mockResolvedValue({ id: ACCOUNT_ID });

      mocks.transactionFindMany.mockResolvedValue([
        {
          id: '55555555-5555-4555-8555-555555555555',
          amountMinor: 25000n,
          description: 'Groceries',
          category: null,
        },
      ]);

      mocks.transactionCount.mockResolvedValue(21);

      const response = await authenticated()
        .get(`/api/finance/accounts/${ACCOUNT_ID}/transactions?page=2&limit=10`);

      expect(response.status).toBe(200);

      expect(response.body.pagination).toEqual({
        page: 2,
        limit: 10,
        total: 21,
        totalPages: 3,
      });

      expect(response.body.transactions[0].amountMinor).toBe('25000');

      expect(mocks.transactionFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: USER_ID,
            accountId: ACCOUNT_ID,
            deletedAt: null,
          },
          skip: 10,
          take: 10,
        }),
      );
    });

    it('does not query transactions for an account not owned by the user', async () => {
      mocks.accountFindFirst.mockResolvedValue(null);

      const response = await authenticated()
        .get(`/api/finance/accounts/${OTHER_ACCOUNT_ID}/transactions`);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('ACCOUNT_NOT_FOUND');
      expect(mocks.transactionFindMany).not.toHaveBeenCalled();
    });
  });

  describe('Categories', () => {
    it('lists active categories for the authenticated user', async () => {
      mocks.categoryFindMany.mockResolvedValue([
        {
          id: '44444444-4444-4444-8444-444444444444',
          name: 'Food',
          kind: 'EXPENSE',
          isArchived: false,
        },
      ]);

      const response = await authenticated()
        .get('/api/finance/categories');

      expect(response.status).toBe(200);
      expect(response.body.count).toBe(1);

      expect(mocks.categoryFindMany).toHaveBeenCalledWith({
        where: {
          userId: USER_ID,
          isArchived: false,
        },
        orderBy: { name: 'asc' },
      });
    });

    it('filters categories by valid kind', async () => {
      const response = await authenticated()
        .get('/api/finance/categories?kind=EXPENSE');

      expect(response.status).toBe(200);

      expect(mocks.categoryFindMany).toHaveBeenCalledWith({
        where: {
          userId: USER_ID,
          isArchived: false,
          kind: 'EXPENSE',
        },
        orderBy: { name: 'asc' },
      });
    });

    it('rejects invalid category kinds', async () => {
      const response = await authenticated()
        .get('/api/finance/categories?kind=INVALID');

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_CATEGORY_KIND');
      expect(mocks.categoryFindMany).not.toHaveBeenCalled();
    });

    it('rejects invalid category creation input', async () => {
      const response = await authenticated()
        .post('/api/finance/categories')
        .send({
          name: '',
          kind: 'INVALID',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(mocks.categoryCreate).not.toHaveBeenCalled();
    });

    it('creates a category for the authenticated user', async () => {
      const response = await authenticated()
        .post('/api/finance/categories')
        .send({
          name: 'Food',
          kind: 'EXPENSE',
        });

      expect(response.status).toBe(201);
      expect(response.body.message).toBe('Category created successfully.');

      expect(mocks.categoryCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: USER_ID,
            name: 'Food',
            kind: 'EXPENSE',
          }),
        }),
      );
    });
  });
});
