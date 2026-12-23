import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { getRuntimePrisma } from './runtime-context.js';

let localPrisma: PrismaClient | undefined;

function getLocalPrisma(): PrismaClient {
  if (localPrisma) return localPrisma;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is required when running the API outside a Cloudflare Worker.',
    );
  }

  localPrisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 10_000,
    }),
    log: String(process.env.NODE_ENV) === 'development' ? ['warn', 'error'] : ['error'],
  });

  return localPrisma;
}

/**
 * Existing route modules keep importing `prisma`.
 * A Worker request resolves to its own AsyncLocalStorage-scoped client;
 * local Node development resolves to a lazily-created singleton.
 */
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = getRuntimePrisma() ?? getLocalPrisma();
    const value = Reflect.get(client, property, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

export async function disconnectLocalPrisma(): Promise<void> {
  if (!localPrisma) return;
  await localPrisma.$disconnect();
  localPrisma = undefined;
}

