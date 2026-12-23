import { Router } from 'express';
import { z } from 'zod';
import { AccountType, CategoryKind } from '@prisma/client';
import { prisma } from './lib/prisma.js';
import { requireAuth } from './auth.js';
import { ensureDefaultCategories } from './default-categories.js';

export const financeRouter = Router();

financeRouter.use(requireAuth);

// --------------------------------------------------
// VALIDATION
// --------------------------------------------------

const accountSchema = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.nativeEnum(AccountType).default(AccountType.OTHER),
  currency: z.string().regex(/^[A-Z]{3}$/).default('INR'),
  openingBalanceMinor: z.string().regex(/^-?\d+$/).max(19).default('0'),
  notes: z.string().max(1000).nullable().optional(),
});

const accountUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  type: z.nativeEnum(AccountType).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  openingBalanceMinor: z.string().regex(/^-?\d+$/).max(19).optional(),
  notes: z.string().max(1000).nullable().optional(),
}).refine((data) => Object.keys(data).length > 0, {
  message: 'Provide at least one field to update.',
});

const categorySchema = z.object({
  name: z.string().trim().min(1).max(100),
  kind: z.nativeEnum(CategoryKind),
  color: z.string().max(30).optional(),
  icon: z.string().max(50).optional(),
});

const accountIdSchema = z.string().uuid();

function serializeAccount(account: {
  openingBalanceMinor: bigint;
  [key: string]: unknown;
}) {
  return {
    ...account,
    openingBalanceMinor: account.openingBalanceMinor.toString(),
  };
}

function serializeTransaction(transaction: {
  amountMinor: bigint;
  [key: string]: unknown;
}) {
  return {
    ...transaction,
    amountMinor: transaction.amountMinor.toString(),
  };
}

// --------------------------------------------------
// ACCOUNT MANAGEMENT
// --------------------------------------------------

// GET /api/finance/accounts
// By default, returns active accounts.
// ?includeArchived=true returns all accounts.

financeRouter.get('/accounts', async (req, res, next) => {
  try {
    const includeArchived = req.query.includeArchived === 'true';

    const accounts = await prisma.account.findMany({
      where: {
        userId: res.locals.userId,
        ...(includeArchived ? {} : { isActive: true }),
      },
      orderBy: [
        { isActive: 'desc' },
        { createdAt: 'asc' },
      ],
    });

    return res.json({
      count: accounts.length,
      accounts: accounts.map(serializeAccount),
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/finance/accounts
// Create a new account.

financeRouter.post('/accounts', async (req, res, next) => {
  try {
    const parsed = accountSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid account details.',
          details: parsed.error.flatten(),
        },
      });
    }

    const account = await prisma.account.create({
      data: {
        userId: res.locals.userId,
        name: parsed.data.name,
        type: parsed.data.type,
        currency: parsed.data.currency,
        openingBalanceMinor: BigInt(parsed.data.openingBalanceMinor),
        notes: parsed.data.notes,
      },
    });

    return res.status(201).json({
      message: 'Account created successfully.',
      account: serializeAccount(account),
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/finance/accounts/:id
// Get one account.

financeRouter.get('/accounts/:id', async (req, res, next) => {
  try {
    const id = accountIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID.',
        },
      });
    }

    const account = await prisma.account.findFirst({
      where: {
        id: id.data,
        userId: res.locals.userId,
      },
    });

    if (!account) {
      return res.status(404).json({
        error: {
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found.',
        },
      });
    }

    return res.json({ account: serializeAccount(account) });
  } catch (error) {
    next(error);
  }
});

// PATCH /api/finance/accounts/:id
// Update account details.
// Opening balance can only be changed before transactions exist.

financeRouter.patch('/accounts/:id', async (req, res, next) => {
  try {
    const id = accountIdSchema.safeParse(req.params.id);
    const parsed = accountUpdateSchema.safeParse(req.body);

    if (!id.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID.',
        },
      });
    }

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid account update.',
          details: parsed.error.flatten(),
        },
      });
    }

    const existing = await prisma.account.findFirst({
      where: {
        id: id.data,
        userId: res.locals.userId,
      },
    });

    if (!existing) {
      return res.status(404).json({
        error: {
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found.',
        },
      });
    }

    if (parsed.data.openingBalanceMinor !== undefined) {
      const transactionCount = await prisma.transaction.count({
        where: {
          userId: res.locals.userId,
          accountId: id.data,
          deletedAt: null,
        },
      });

      if (transactionCount > 0) {
        return res.status(409).json({
          error: {
            code: 'OPENING_BALANCE_LOCKED',
            message: 'Opening balance cannot be changed after transactions have been recorded.',
          },
        });
      }
    }

    const { openingBalanceMinor, ...otherFields } = parsed.data;

    const account = await prisma.account.update({
      where: { id: id.data },
      data: {
        ...otherFields,
        ...(openingBalanceMinor !== undefined
          ? { openingBalanceMinor: BigInt(openingBalanceMinor) }
          : {}),
      },
    });

    return res.json({
      message: 'Account updated successfully.',
      account: serializeAccount(account),
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/finance/accounts/:id/archive
// Archive instead of deleting financial records.

financeRouter.post('/accounts/:id/archive', async (req, res, next) => {
  try {
    const id = accountIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID.',
        },
      });
    }

    const account = await prisma.account.findFirst({
      where: {
        id: id.data,
        userId: res.locals.userId,
      },
    });

    if (!account) {
      return res.status(404).json({
        error: {
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found.',
        },
      });
    }

    if (!account.isActive) {
      return res.status(409).json({
        error: {
          code: 'ACCOUNT_ALREADY_ARCHIVED',
          message: 'Account is already archived.',
        },
      });
    }

    const updated = await prisma.account.update({
      where: { id: id.data },
      data: { isActive: false },
    });

    return res.json({
      message: 'Account archived successfully.',
      account: serializeAccount(updated),
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/finance/accounts/:id/restore
// Restore an archived account.

financeRouter.post('/accounts/:id/restore', async (req, res, next) => {
  try {
    const id = accountIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID.',
        },
      });
    }

    const account = await prisma.account.findFirst({
      where: {
        id: id.data,
        userId: res.locals.userId,
      },
    });

    if (!account) {
      return res.status(404).json({
        error: {
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found.',
        },
      });
    }

    if (account.isActive) {
      return res.status(409).json({
        error: {
          code: 'ACCOUNT_ALREADY_ACTIVE',
          message: 'Account is already active.',
        },
      });
    }

    const updated = await prisma.account.update({
      where: { id: id.data },
      data: { isActive: true },
    });

    return res.json({
      message: 'Account restored successfully.',
      account: serializeAccount(updated),
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/finance/accounts/:id/transactions
// Paginated transaction history for one account.

financeRouter.get('/accounts/:id/transactions', async (req, res, next) => {
  try {
    const id = accountIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_ACCOUNT_ID',
          message: 'Invalid account ID.',
        },
      });
    }

    const page = z.coerce.number().int().min(1).default(1).safeParse(
      req.query.page ?? '1',
    );

    const limit = z.coerce.number().int().min(1).max(100).default(20).safeParse(
      req.query.limit ?? '20',
    );

    if (!page.success || !limit.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_PAGINATION',
          message: 'Page must be positive and limit must be between 1 and 100.',
        },
      });
    }

    const account = await prisma.account.findFirst({
      where: {
        id: id.data,
        userId: res.locals.userId,
      },
      select: { id: true },
    });

    if (!account) {
      return res.status(404).json({
        error: {
          code: 'ACCOUNT_NOT_FOUND',
          message: 'Account not found.',
        },
      });
    }

    const skip = (page.data - 1) * limit.data;

    const where = {
      userId: res.locals.userId,
      accountId: id.data,
      deletedAt: null,
    };

    const [transactions, total] = await prisma.$transaction([
      prisma.transaction.findMany({
        where,
        include: {
          category: true,
        },
        orderBy: [
          { occurredAt: 'desc' },
          { createdAt: 'desc' },
        ],
        skip,
        take: limit.data,
      }),
      prisma.transaction.count({ where }),
    ]);

    return res.json({
      accountId: id.data,
      pagination: {
        page: page.data,
        limit: limit.data,
        total,
        totalPages: Math.ceil(total / limit.data),
      },
      transactions: transactions.map(serializeTransaction),
    });
  } catch (error) {
    next(error);
  }
});

// --------------------------------------------------
// CATEGORY MANAGEMENT
// --------------------------------------------------

// GET /api/finance/categories

financeRouter.get('/categories', async (req, res, next) => {
  try {
    const kind = req.query.kind;

    if (
      kind !== undefined &&
      kind !== CategoryKind.INCOME &&
      kind !== CategoryKind.EXPENSE
    ) {
      return res.status(400).json({
        error: {
          code: 'INVALID_CATEGORY_KIND',
          message: 'Category kind must be INCOME or EXPENSE.',
        },
      });
    }

    await ensureDefaultCategories(res.locals.userId);

    const categories = await prisma.category.findMany({
      where: {
        userId: res.locals.userId,
        isArchived: false,
        ...(kind ? { kind } : {}),
      },
      orderBy: { name: 'asc' },
    });

    return res.json({
      count: categories.length,
      categories,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/finance/categories

financeRouter.post('/categories', async (req, res, next) => {
  try {
    const parsed = categorySchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid category details.',
          details: parsed.error.flatten(),
        },
      });
    }

    const category = await prisma.category.create({
      data: {
        userId: res.locals.userId,
        name: parsed.data.name,
        kind: parsed.data.kind,
        color: parsed.data.color,
        icon: parsed.data.icon,
      },
    });

    return res.status(201).json({
      message: 'Category created successfully.',
      category,
    });
  } catch (error) {
    next(error);
  }
});
