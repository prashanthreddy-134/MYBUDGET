import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  getRuntimeEnv,
  getRuntimePrisma,
  runWithRuntimeContext,
} from '../lib/runtime-context.js';

describe('request runtime context', () => {
  it('keeps Prisma clients and environment bindings isolated across concurrent requests', async () => {
    const firstPrisma = {} as PrismaClient;
    const secondPrisma = {} as PrismaClient;

    const [first, second] = await Promise.all([
      runWithRuntimeContext(
        {
          prisma: firstPrisma,
          env: { NODE_ENV: 'production', OWNER_SETUP_SECRET: 'first-secret' },
        },
        async () => {
          await Promise.resolve();
          return {
            prisma: getRuntimePrisma(),
            secret: getRuntimeEnv('OWNER_SETUP_SECRET'),
          };
        },
      ),
      runWithRuntimeContext(
        {
          prisma: secondPrisma,
          env: { NODE_ENV: 'production', OWNER_SETUP_SECRET: 'second-secret' },
        },
        async () => {
          await Promise.resolve();
          return {
            prisma: getRuntimePrisma(),
            secret: getRuntimeEnv('OWNER_SETUP_SECRET'),
          };
        },
      ),
    ]);

    expect(first.prisma).toBe(firstPrisma);
    expect(first.secret).toBe('first-secret');
    expect(second.prisma).toBe(secondPrisma);
    expect(second.secret).toBe('second-secret');
  });
});
