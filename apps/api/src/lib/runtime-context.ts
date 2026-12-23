import { AsyncLocalStorage } from 'node:async_hooks';
import type { PrismaClient } from '@prisma/client';

export interface RuntimeEnvironment {
  NODE_ENV?: string;
  CORS_ORIGIN?: string;
  OWNER_SETUP_SECRET?: string;
}

export interface RuntimeContext {
  prisma: PrismaClient;
  env: RuntimeEnvironment;
}

const runtimeStorage = new AsyncLocalStorage<RuntimeContext>();

export function runWithRuntimeContext<T>(
  context: RuntimeContext,
  callback: () => T,
): T {
  return runtimeStorage.run(context, callback);
}

export function getRuntimePrisma(): PrismaClient | undefined {
  return runtimeStorage.getStore()?.prisma;
}

export function getRuntimeEnv(name: keyof RuntimeEnvironment): string | undefined {
  const requestValue = runtimeStorage.getStore()?.env[name];
  if (requestValue !== undefined) return requestValue;
  return process.env[name];
}
