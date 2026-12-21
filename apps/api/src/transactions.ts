
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  CategoryKind,
  TransactionType,
  Prisma,
} from '@prisma/client';

import { prisma } from './lib/prisma.js';
import { requireAuth } from './auth.js';

export const transactionsRouter = Router();

transactionsRouter.use(requireAuth);

const amountSchema = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter a positive amount with up to 2 decimal places.');

const transactionSchema = z.object({
  accountId: z.string().uuid(),
  categoryId: z.string().uuid().optional().nullable(),
  type: z.enum([TransactionType.INCOME, TransactionType.EXPENSE]),
  amount: amountSchema,
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  description: z.string().trim().max(500).optional(),
  merchant: z.string().trim().max(200).optional(),
  paymentMethod: z.string().trim().max(100).optional(),
  occurredAt: z.string().datetime({ offset: true }),
  idempotencyKey: z.string().min(8).max(128).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

function toMinorUnits(amount: string): bigint {
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function serializeTransaction<T extends {
  amountMinor: bigint;
}>(transaction: T) {
  return {
    ...transaction,
    amountMinor: transaction.amountMinor.toString(),
  };
}

async function validateOwnership(
  userId: string,
  data: z.infer<typeof transactionSchema>,
) {
  const account = await prisma.account.findFirst({
    where: {
      id: data.accountId,
      userId,
      isActive: true,
    },
  });

  if (!account) {
    return { error: 'ACCOUNT_NOT_FOUND' as const };
  }

  const currency = data.currency ?? account.currency;

  if (currency !== account.currency) {
    return { error: 'ACCOUNT_CURRENCY_MISMATCH' as const };
  }

  if (data.categoryId) {
    const category = await prisma.category.findFirst({
      where: {
        id: data.categoryId,
        userId,
        isArchived: false,
      },
    });

    const expectedKind =
      data.type === TransactionType.INCOME
        ? CategoryKind.INCOME
        : CategoryKind.EXPENSE;

    if (!category || category.kind !== expectedKind) {
      return { error: 'INVALID_CATEGORY' as const };
    }
  }

  return { account };
}

// LIST TRANSACTIONS
transactionsRouter.get('/', async (req, res, next) => {
  try {
    const querySchema = z.object({
      type: z.enum(['INCOME', 'EXPENSE']).optional(),
      accountId: z.string().uuid().optional(),
      from: z.string().datetime({ offset: true }).optional(),
      to: z.string().datetime({ offset: true }).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(25),
    });

    const parsed = querySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten(),
        },
      });
    }

    const { type, accountId, from, to, page, limit } = parsed.data;

    if (from && to && new Date(from) > new Date(to)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_DATE_RANGE',
          message: 'The start date must be before the end date.',
        },
      });
    }

    const where = {
      userId: res.locals.userId as string,
      deletedAt: null,
      ...(type ? { type: type as TransactionType } : {}),
      ...(accountId ? { accountId } : {}),
      ...(from || to
        ? {
            occurredAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
    };

    const [transactions, total] = await prisma.$transaction([
      prisma.transaction.findMany({
        where,
        include: {
          account: { select: { id: true, name: true, currency: true } },
          category: { select: { id: true, name: true, kind: true } },
        },
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.transaction.count({ where }),
    ]);

    return res.json({
      transactions: transactions.map(serializeTransaction),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    next(error);
  }
});

// CREATE TRANSACTION
transactionsRouter.post('/', async (req, res, next) => {
  try {
    const parsed = transactionSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten(),
        },
      });
    }

    const userId = res.locals.userId as string;
    const data = parsed.data;

    const ownership = await validateOwnership(userId, data);

    if ('error' in ownership) {
      return res.status(400).json({
        error: {
          code: ownership.error,
          message: 'The account, currency or category is invalid.',
        },
      });
    }

    const transaction = await prisma.transaction.create({
      data: {
        userId,
        accountId: data.accountId,
        categoryId: data.categoryId ?? null,
        type: data.type,
        amountMinor: toMinorUnits(data.amount),
        currency: data.currency ?? ownership.account.currency,
        description: data.description,
        merchant: data.merchant,
        paymentMethod: data.paymentMethod,
        occurredAt: new Date(data.occurredAt),
        idempotencyKey: data.idempotencyKey ?? randomUUID(),
        tags: data.tags ?? [],
      },
      include: {
        account: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
      },
    });

    return res.status(201).json({
      transaction: serializeTransaction(transaction),
    });
  } catch (error) {
    next(error);
  }
});

// BULK CREATE TRANSACTIONS
transactionsRouter.post('/bulk', async (req, res, next) => {
  try {
    const bulkSchema = z.object({
      transactions: z.array(transactionSchema).min(1).max(500),
    });

    const parsed = bulkSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Provide between 1 and 500 valid transaction records.',
          details: parsed.error.flatten(),
        },
      });
    }

    const userId = res.locals.userId as string;
    const rows = parsed.data.transactions;

    // Validate every row before inserting any row.
    const prepared: Prisma.TransactionCreateManyInput[] = [];

    for (let index = 0; index < rows.length; index++) {
      const data = rows[index];
      const ownership = await validateOwnership(userId, data);

      if ('error' in ownership) {
        return res.status(400).json({
          error: {
            code: ownership.error,
            message: `Transaction row ${index + 1} has invalid account, currency or category.`,
            row: index + 1,
          },
        });
      }

      prepared.push({
        userId,
        accountId: data.accountId,
        categoryId: data.categoryId ?? null,
        type: data.type,
        amountMinor: toMinorUnits(data.amount),
        currency: data.currency ?? ownership.account.currency,
        description: data.description,
        merchant: data.merchant,
        paymentMethod: data.paymentMethod,
        occurredAt: new Date(data.occurredAt),
        idempotencyKey: data.idempotencyKey ?? randomUUID(),
        tags: data.tags ?? [],
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      return tx.transaction.createMany({
        data: prepared,
        skipDuplicates: false,
      });
    });

    return res.status(201).json({
      message: 'Bulk transaction import completed.',
      created: result.count,
    });
  } catch (error) {
    next(error);
  }
});

// UPDATE TRANSACTION
transactionsRouter.patch('/:id', async (req, res, next) => {
  try {
    const idSchema = z.string().uuid();
    const idParsed = idSchema.safeParse(req.params.id);

    if (!idParsed.success) {
      return res.status(400).json({
        error: { code: 'INVALID_TRANSACTION_ID' },
      });
    }

    const parsed = transactionSchema
      .omit({ idempotencyKey: true })
      .partial()
      .safeParse(req.body);

    if (!parsed.success || Object.keys(req.body).length === 0) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          details: parsed.success ? undefined : parsed.error.flatten(),
        },
      });
    }

    const userId = res.locals.userId as string;
    const existing = await prisma.transaction.findFirst({
      where: {
        id: idParsed.data,
        userId,
        deletedAt: null,
      },
    });

    if (!existing) {
      return res.status(404).json({
        error: { code: 'TRANSACTION_NOT_FOUND' },
      });
    }

    const data = parsed.data;

    const accountId = data.accountId ?? existing.accountId;
    const type = data.type ?? existing.type;

    if (
      type !== TransactionType.INCOME &&
      type !== TransactionType.EXPENSE
    ) {
      return res.status(400).json({
        error: { code: 'INVALID_TRANSACTION_TYPE' },
      });
    }

    const account = await prisma.account.findFirst({
      where: { id: accountId, userId, isActive: true },
    });

    if (!account) {
      return res.status(400).json({
        error: { code: 'ACCOUNT_NOT_FOUND' },
      });
    }

    const categoryId =
      data.categoryId === undefined
        ? existing.categoryId
        : data.categoryId;

    if (categoryId) {
      const category = await prisma.category.findFirst({
        where: { id: categoryId, userId, isArchived: false },
      });

      const expectedKind =
        type === TransactionType.INCOME
          ? CategoryKind.INCOME
          : CategoryKind.EXPENSE;

      if (!category || category.kind !== expectedKind) {
        return res.status(400).json({
          error: { code: 'INVALID_CATEGORY' },
        });
      }
    }

    const currency = data.currency ?? existing.currency;

    if (currency !== account.currency) {
      return res.status(400).json({
        error: { code: 'ACCOUNT_CURRENCY_MISMATCH' },
      });
    }

    const updated = await prisma.transaction.update({
      where: { id: existing.id },
      data: {
        ...(data.accountId ? { accountId: data.accountId } : {}),
        ...(data.categoryId !== undefined ? { categoryId: data.categoryId } : {}),
        ...(data.type ? { type: data.type } : {}),
        ...(data.amount ? { amountMinor: toMinorUnits(data.amount) } : {}),
        ...(data.currency ? { currency: data.currency } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.merchant !== undefined ? { merchant: data.merchant } : {}),
        ...(data.paymentMethod !== undefined ? { paymentMethod: data.paymentMethod } : {}),
        ...(data.occurredAt ? { occurredAt: new Date(data.occurredAt) } : {}),
        ...(data.tags ? { tags: data.tags } : {}),
      },
    });

    return res.json({
      transaction: serializeTransaction(updated),
    });
  } catch (error) {
    next(error);
  }
});

// SOFT DELETE TRANSACTION
transactionsRouter.delete('/:id', async (req, res, next) => {
  try {
    const parsed = z.string().uuid().safeParse(req.params.id);

    if (!parsed.success) {
      return res.status(400).json({
        error: { code: 'INVALID_TRANSACTION_ID' },
      });
    }

    const result = await prisma.transaction.updateMany({
      where: {
        id: parsed.data,
        userId: res.locals.userId,
        deletedAt: null,
      },
      data: {
        deletedAt: new Date(),
      },
    });

    if (result.count === 0) {
      return res.status(404).json({
        error: { code: 'TRANSACTION_NOT_FOUND' },
      });
    }

    return res.json({
      message: 'Transaction moved to deleted records.',
    });
  } catch (error) {
    next(error);
  }
});
