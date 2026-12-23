import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { httpServerHandler } from 'cloudflare:node';
import { app } from './app.js';
import { runWithRuntimeContext } from './lib/runtime-context.js';

interface WorkerEnv extends Env {
  OWNER_SETUP_SECRET?: string;
  
}

const PORT = 8787;

// Cloudflare's Node HTTP integration routes Worker requests to this Express server.
app.listen(PORT);
const expressHandler = httpServerHandler({ port: PORT });

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const prisma = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: env.HYPERDRIVE.connectionString,
        max: 1,
        connectionTimeoutMillis: 10_000,
      }),
      log: ['error'],
    });

    try {
      return await runWithRuntimeContext(
        {
          prisma,
          env: {
            NODE_ENV: env.NODE_ENV,
            CORS_ORIGIN: env.CORS_ORIGIN,
            OWNER_SETUP_SECRET: env.OWNER_SETUP_SECRET,
          },
        },
        () => expressHandler.fetch!(request as unknown as Parameters<NonNullable<typeof expressHandler.fetch>>[0], env, ctx),
      );
    } finally {
      await prisma.$disconnect();
    }
  },
} satisfies ExportedHandler<WorkerEnv>;


