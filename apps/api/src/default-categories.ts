
import { CategoryKind } from '@prisma/client';
import { prisma } from './lib/prisma.js';

const DEFAULT_CATEGORIES = [
  { name: 'Food & Dining', kind: CategoryKind.EXPENSE },
  { name: 'Groceries', kind: CategoryKind.EXPENSE },
  { name: 'Electronics', kind: CategoryKind.EXPENSE },
  { name: 'Transportation', kind: CategoryKind.EXPENSE },
  { name: 'Shopping', kind: CategoryKind.EXPENSE },
  { name: 'Rent & Housing', kind: CategoryKind.EXPENSE },
  { name: 'Utilities & Bills', kind: CategoryKind.EXPENSE },
  { name: 'Health & Medical', kind: CategoryKind.EXPENSE },
  { name: 'Education', kind: CategoryKind.EXPENSE },
  { name: 'Entertainment', kind: CategoryKind.EXPENSE },
  { name: 'Travel', kind: CategoryKind.EXPENSE },
  { name: 'Personal Care', kind: CategoryKind.EXPENSE },
  { name: 'Other Expenses', kind: CategoryKind.EXPENSE },
   
  { name: 'Salary', kind: CategoryKind.INCOME },
  { name: 'Freelance', kind: CategoryKind.INCOME },
  { name: 'Business', kind: CategoryKind.INCOME },
  { name: 'Investments', kind: CategoryKind.INCOME },
  { name: 'Interest', kind: CategoryKind.INCOME },
  { name: 'Gifts', kind: CategoryKind.INCOME },
  { name: 'Other Income', kind: CategoryKind.INCOME },
] satisfies Array<{ name: string; kind: CategoryKind }>;

export async function ensureDefaultCategories(userId: string) {
  return prisma.category.createMany({
    data: DEFAULT_CATEGORIES.map((category) => ({
      ...category,
      userId,
    })),
    skipDuplicates: true,
  });
}

