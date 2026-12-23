
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';

import cors from 'cors';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';

import { authRouter } from './auth.js';
import { billsRouter } from './bills.js';
import { financeRouter } from './finance.js';
import { prisma } from './lib/prisma.js';
import { getRuntimeEnv } from './lib/runtime-context.js';
import { settingsRouter } from './settings.js';
import { transactionsRouter } from './transactions.js';

export const app = express();

// --------------------------------------------------
// SECURITY CONFIGURATION
// --------------------------------------------------

app.disable('x-powered-by');

app.use(helmet());

// CORS MUST RUN BEFORE ALL API ROUTES.
// Resolve the allowlist per request so Worker bindings are not copied into
// mutable process-wide state.
app.use(
  cors({
    origin(origin, callback) {
      const allowedOrigins = (getRuntimeEnv('CORS_ORIGIN') ?? 'http://localhost:5173')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);

      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  }),
);

// --------------------------------------------------
// REQUEST CONFIGURATION
// --------------------------------------------------

app.use(express.json({ limit: '1mb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Request-ID', randomUUID());
  next();
});

// --------------------------------------------------
// DATABASE HEALTH CHECK
// --------------------------------------------------

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    return res.status(200).json({
      status: 'ok',
      service: 'mybudget-api',
      version: '1.0.0',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Database health check failed:', error);

    return res.status(503).json({
      status: 'error',
      service: 'mybudget-api',
      database: 'disconnected',
      timestamp: new Date().toISOString(),
    });
  }
});

// --------------------------------------------------
// API ROUTES
// All routes are mounted AFTER CORS and JSON middleware
// --------------------------------------------------

app.use('/api/auth', authRouter);
app.use('/api/finance', financeRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/bills', billsRouter);
app.use('/api/settings', settingsRouter);

// --------------------------------------------------
// 404 HANDLER
// --------------------------------------------------

app.use((_req, res) => {
  return res.status(404).json({
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested API route does not exist.',
    },
  });
});

// --------------------------------------------------
// CENTRAL ERROR HANDLER
// --------------------------------------------------

app.use(
  (
    error: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction,
  ) => {
    if (error instanceof Error) {
  console.error('Unhandled API error:', {
    name: error.name,
    message: error.message,
    stack: error.stack,
    cause: error.cause,
  });
} else {
  console.error('Unhandled non-Error exception:', error);
}

    return res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
      },
    });
  },
);
