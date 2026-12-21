
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { BillStatus, CategoryKind, TransactionType } from '@prisma/client';

import { prisma } from './lib/prisma.js';
import { requireAuth } from './auth.js';

export const billsRouter = Router();

billsRouter.use(requireAuth);

const amountSchema = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter a positive amount with up to 2 decimal places.');

const createBillSchema = z.object({
  name: z.string().trim().min(1).max(150),
  amount: amountSchema,
  currency: z.string().regex(/^[A-Z]{3}$/).default('INR'),
  dueDate: z.string().datetime({ offset: true }),
  recurrenceRule: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

const updateBillSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  amount: amountSchema.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  dueDate: z.string().datetime({ offset: true }).optional(),
  recurrenceRule: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

const payBillSchema = z.object({
  accountId: z.string().uuid(),
  categoryId: z.string().uuid().optional().nullable(),
  paidAt: z.string().datetime({ offset: true }).optional(),
  paymentMethod: z.string().trim().max(100).optional(),
});

function toMinorUnits(amount: string): bigint {
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function serializeBill<T extends {
  amountMinor: bigint;
  paidTransaction?: { amountMinor: bigint } | null;
}>(bill: T) {
  return {
    ...bill,
    amountMinor: bill.amountMinor.toString(),
    ...(bill.paidTransaction
      ? {
          paidTransaction: {
            ...bill.paidTransaction,
            amountMinor: bill.paidTransaction.amountMinor.toString(),
          },
        }
      : {}),
  };
}

// --------------------------------------------------
// LIST BILLS
// GET /api/bills
// --------------------------------------------------

billsRouter.get('/', async (req, res, next) => {
  try {
    const querySchema = z.object({
      status: z.nativeEnum(BillStatus).optional(),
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

    const { status, from, to, page, limit } = parsed.data;

    if (from && to && new Date(from) > new Date(to)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_DATE_RANGE',
          message: 'The start date must be before the end date.',
        },
      });
    }

    const userId = res.locals.userId as string;
// Bills are entered at local noon by the frontend.
// Allow the entire due date to pass before marking overdue.
const overdueCutoff = new Date(
  Date.now() - 12 * 60 * 60 * 1000
);

// Mark bills overdue only after their due date has passed.
await prisma.bill.updateMany({
  where: {
    userId,
    status: BillStatus.PENDING,
    dueDate: { lt: overdueCutoff },
  },
  data: {
    status: BillStatus.OVERDUE,
  },
});

// Correct bills previously marked overdue prematurely.
await prisma.bill.updateMany({
  where: {
    userId,
    status: BillStatus.OVERDUE,
    dueDate: { gte: overdueCutoff },
  },
  data: {
    status: BillStatus.PENDING,
  },
});

    const where = {
      userId,
      ...(status ? { status } : {}),
      ...(from || to
        ? {
            dueDate: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
    };

    const [bills, total] = await prisma.$transaction([
      prisma.bill.findMany({
        where,
        include: {
          subscription: {
            select: { id: true, name: true },
          },
          paidTransaction: {
            select: {
              id: true,
              amountMinor: true,
              occurredAt: true,
              accountId: true,
            },
          },
        },
        orderBy: [{ dueDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.bill.count({ where }),
    ]);

    return res.json({
      bills: bills.map(serializeBill),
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

// --------------------------------------------------
// CREATE BILL
// POST /api/bills
// --------------------------------------------------

billsRouter.post('/', async (req, res, next) => {
  try {
    const parsed = createBillSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          details: parsed.error.flatten(),
        },
      });
    }

    const data = parsed.data;
    const userId = res.locals.userId as string;

    const bill = await prisma.bill.create({
      data: {
        userId,
        name: data.name,
        amountMinor: toMinorUnits(data.amount),
        currency: data.currency,
        dueDate: new Date(data.dueDate),
        recurrenceRule: data.recurrenceRule ?? null,
        notes: data.notes ?? null,
        status: BillStatus.PENDING,
      },
    });

    return res.status(201).json({
      bill: serializeBill(bill),
    });
  } catch (error) {
    next(error);
  }
});

// --------------------------------------------------
// UPDATE UNPAID BILL
// PATCH /api/bills/:id
// --------------------------------------------------

billsRouter.patch('/:id', async (req, res, next) => {
  try {
    const idParsed = z.string().uuid().safeParse(req.params.id);

    if (!idParsed.success) {
      return res.status(400).json({
        error: { code: 'INVALID_BILL_ID' },
      });
    }

    const parsed = updateBillSchema.safeParse(req.body);

    if (
      !parsed.success ||
      Object.keys(req.body ?? {}).length === 0
    ) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          details: parsed.success ? undefined : parsed.error.flatten(),
        },
      });
    }

    const userId = res.locals.userId as string;

    const existing = await prisma.bill.findFirst({
      where: {
        id: idParsed.data,
        userId,
      },
    });

    if (!existing) {
      return res.status(404).json({
        error: { code: 'BILL_NOT_FOUND' },
      });
    }

    if (
      existing.status === BillStatus.PAID ||
      existing.status === BillStatus.CANCELLED
    ) {
      return res.status(409).json({
        error: {
          code: 'BILL_NOT_EDITABLE',
          message: 'Paid or cancelled bills cannot be edited.',
        },
      });
    }

    const data = parsed.data;

    const updated = await prisma.bill.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.amount !== undefined
          ? { amountMinor: toMinorUnits(data.amount) }
          : {}),
        ...(data.currency !== undefined ? { currency: data.currency } : {}),
        ...(data.dueDate !== undefined
          ? { dueDate: new Date(data.dueDate) }
          : {}),
        ...(data.recurrenceRule !== undefined
          ? { recurrenceRule: data.recurrenceRule }
          : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        status:
          data.dueDate !== undefined
            ? new Date(data.dueDate).getTime() <
              Date.now() - 12 * 60 * 60 * 1000
              ? BillStatus.OVERDUE
              : BillStatus.PENDING
            : existing.status,
      },
    });

    return res.json({
      bill: serializeBill(updated),
    });
  } catch (error) {
    next(error);
  }
});

// --------------------------------------------------
// PAY BILL
// POST /api/bills/:id/pay
// Creates the expense and marks the bill paid atomically.
// --------------------------------------------------

billsRouter.post('/:id/pay', async (req, res, next) => {
  try {
    const idParsed = z.string().uuid().safeParse(req.params.id);

    if (!idParsed.success) {
      return res.status(400).json({
        error: { code: 'INVALID_BILL_ID' },
      });
    }

    const parsed = payBillSchema.safeParse(req.body);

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

    const bill = await prisma.bill.findFirst({
      where: {
        id: idParsed.data,
        userId,
      },
    });

    if (!bill) {
      return res.status(404).json({
        error: { code: 'BILL_NOT_FOUND' },
      });
    }

    if (bill.status === BillStatus.PAID || bill.paidTransactionId) {
      return res.status(409).json({
        error: {
          code: 'BILL_ALREADY_PAID',
          message: 'This bill already has a recorded payment.',
        },
      });
    }

    if (bill.status === BillStatus.CANCELLED) {
      return res.status(409).json({
        error: {
          code: 'BILL_CANCELLED',
          message: 'A cancelled bill cannot be paid.',
        },
      });
    }

    const account = await prisma.account.findFirst({
      where: {
        id: data.accountId,
        userId,
        isActive: true,
      },
    });

    if (!account) {
      return res.status(400).json({
        error: { code: 'ACCOUNT_NOT_FOUND' },
      });
    }

    if (account.currency !== bill.currency) {
      return res.status(400).json({
        error: {
          code: 'ACCOUNT_CURRENCY_MISMATCH',
          message: 'The payment account currency must match the bill currency.',
        },
      });
    }

    if (data.categoryId) {
      const category = await prisma.category.findFirst({
        where: {
          id: data.categoryId,
          userId,
          isArchived: false,
          kind: CategoryKind.EXPENSE,
        },
      });

      if (!category) {
        return res.status(400).json({
          error: { code: 'INVALID_CATEGORY' },
        });
      }
    }

    const paidAt = data.paidAt
      ? new Date(data.paidAt)
      : new Date();

    const result = await prisma.$transaction(async (tx) => {
      // Unique per bill: concurrent payment attempts cannot both succeed.
      const transaction = await tx.transaction.create({
        data: {
          userId,
          accountId: account.id,
          categoryId: data.categoryId ?? null,
          type: TransactionType.EXPENSE,
          amountMinor: bill.amountMinor,
          currency: bill.currency,
          description: `Bill payment: ${bill.name}`,
          merchant: bill.name,
          paymentMethod: data.paymentMethod,
          occurredAt: paidAt,
          idempotencyKey: `bill-payment:${bill.id}`,
          tags: ['bill-payment'],
        },
      });

      // Only one request can change an unpaid bill to paid.
      const updated = await tx.bill.updateMany({
        where: {
          id: bill.id,
          userId,
          status: {
            in: [BillStatus.PENDING, BillStatus.OVERDUE],
          },
          paidTransactionId: null,
        },
        data: {
          status: BillStatus.PAID,
          paidAt,
          paidTransactionId: transaction.id,
        },
      });

      if (updated.count !== 1) {
        throw new Error('BILL_PAYMENT_CONFLICT');
      }

      return transaction;
    });

    return res.status(200).json({
      message: 'Bill payment recorded successfully.',
      billId: bill.id,
      payment: {
        ...result,
        amountMinor: result.amountMinor.toString(),
      },
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'BILL_PAYMENT_CONFLICT'
    ) {
      return res.status(409).json({
        error: {
          code: 'BILL_PAYMENT_CONFLICT',
          message: 'The bill was changed by another request. Refresh and try again.',
        },
      });
    }

    next(error);
  }
});

// --------------------------------------------------
// CANCEL UNPAID BILL
// DELETE /api/bills/:id
// --------------------------------------------------

billsRouter.delete('/:id', async (req, res, next) => {
  try {
    const idParsed = z.string().uuid().safeParse(req.params.id);

    if (!idParsed.success) {
      return res.status(400).json({
        error: { code: 'INVALID_BILL_ID' },
      });
    }

    const result = await prisma.bill.updateMany({
      where: {
        id: idParsed.data,
        userId: res.locals.userId,
        status: {
          in: [BillStatus.PENDING, BillStatus.OVERDUE],
        },
        paidTransactionId: null,
      },
      data: {
        status: BillStatus.CANCELLED,
      },
    });

    if (result.count === 0) {
      return res.status(404).json({
        error: {
          code: 'BILL_NOT_FOUND_OR_NOT_CANCELLABLE',
          message: 'The bill does not exist or cannot be cancelled.',
        },
      });
    }

    return res.json({
      message: 'Bill cancelled successfully.',
    });
  } catch (error) {
    next(error);
  }
});
