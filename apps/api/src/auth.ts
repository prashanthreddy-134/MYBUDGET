
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from 'express';

import {
  rateLimit,
  ipKeyGenerator,
} from 'express-rate-limit';

import {
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

import { z } from 'zod';

import { prisma } from './lib/prisma.js';
import { getRuntimeEnv } from './lib/runtime-context.js';
import {
  hashPassword,
  verifyPassword,
} from './security/password.js';

export const authRouter = Router();

const COOKIE_NAME = 'mybudget_session';
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Cloudflare-aware client IP extraction.
 */
function getClientIpKey(req: Request): string {
  const cloudflareIp = req.get('cf-connecting-ip')?.trim();
  const clientIp = cloudflareIp || req.ip || 'unknown';

  return ipKeyGenerator(clientIp);
}

/**
 * Initial owner setup rate limiter.
 */
const setupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: getClientIpKey,
});

/**
 * Login rate limiter.
 */
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: getClientIpKey,
});

/**
 * Validation schemas.
 */
const credentialsSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(12).max(128),
});

const setupSchema = credentialsSchema.extend({
  setupSecret: z.string().min(32).max(256),
});

/**
 * Read a cookie from the request.
 */
function getCookie(req: Request, name: string): string | null {
  const cookieHeader = req.headers.cookie;

  if (!cookieHeader) {
    return null;
  }

  for (const item of cookieHeader.split(';')) {
    const separator = item.indexOf('=');

    if (separator < 0) {
      continue;
    }

    const key = item.slice(0, separator).trim();
    const value = item.slice(separator + 1).trim();

    if (key === name) {
      try {
        return decodeURIComponent(value);
      } catch {
        return null;
      }
    }
  }

  return null;
}

/**
 * Hash session tokens before storing them.
 */
function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Secure cookies in production.
 */
function secureCookie(): boolean {
  return getRuntimeEnv('NODE_ENV') === 'production';
}

/**
 * Set authentication session cookie.
 */
function setSessionCookie(res: Response, token: string): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: secureCookie(),
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DURATION_MS,
  });
}

/**
 * Clear authentication session cookie.
 */
function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: secureCookie(),
    sameSite: 'lax',
    path: '/',
  });
}

/**
 * Constant-time setup secret comparison.
 */
function secretMatches(provided: string, expected: string): boolean {
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);

  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(providedBuffer, expectedBuffer);
}

/**
 * Create a database session and set its cookie.
 */
async function createSession(
  userId: string,
  res: Response,
): Promise<void> {
  const token = randomBytes(32).toString('base64url');

  const expiresAt = new Date(
    Date.now() + SESSION_DURATION_MS,
  );

  await prisma.session.create({
    data: {
      userId,
      tokenHash: tokenHash(token),
      expiresAt,
    },
  });

  setSessionCookie(res, token);
}

/**
 * Authentication middleware.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void | Response> {
  try {
    const token = getCookie(req, COOKIE_NAME);

    if (!token || token.length > 128) {
      return res.status(401).json({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Please sign in.',
        },
      });
    }

    const session = await prisma.session.findUnique({
      where: {
        tokenHash: tokenHash(token),
      },
      select: {
        userId: true,
        expiresAt: true,
        revokedAt: true,
        user: {
          select: {
            isActive: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !session.user.isActive
    ) {
      clearSessionCookie(res);

      return res.status(401).json({
        error: {
          code: 'INVALID_SESSION',
          message: 'Your session is invalid or expired.',
        },
      });
    }

    res.locals.userId = session.userId;

    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Initial owner account setup.
 *
 * Requires the configured setup secret.
 * Only succeeds when no user exists.
 */
authRouter.post('/setup', setupLimiter, async (req, res, next) => {
  try {
    const parsed = setupSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Provide a valid email, password and setup secret.',
        },
      });
    }

    const expectedSecret = getRuntimeEnv('OWNER_SETUP_SECRET');

    const setupSecretMatches = expectedSecret
      ? secretMatches(parsed.data.setupSecret, expectedSecret)
      : false;

    if (!setupSecretMatches) {
      return res.status(403).json({
        error: {
          code: 'SETUP_NOT_AUTHORIZED',
          message: 'Owner setup is not authorized.',
        },
      });
    }

    const existingUsers = await prisma.user.count();

    if (existingUsers > 0) {
      return res.status(409).json({
        error: {
          code: 'OWNER_ALREADY_EXISTS',
          message: 'Initial owner setup has already been completed.',
        },
      });
    }

    const passwordHash = await hashPassword(
      parsed.data.password,
    );

    const email = parsed.data.email.toLowerCase();

    /**
     * Transaction protects against concurrent owner creation.
     */
    const user = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(73421, 1)::text AS lock_acquired
      `;

      const userCount = await tx.user.count();

      if (userCount > 0) {
        return null;
      }

      return tx.user.create({
        data: {
          email,
          passwordHash,
          appSettings: {
            create: {
              defaultCurrency: 'INR',
              timezone: 'Asia/Kolkata',
            },
          },
        },
        select: {
          id: true,
          email: true,
          createdAt: true,
        },
      });
    });

    if (!user) {
      return res.status(409).json({
        error: {
          code: 'OWNER_ALREADY_EXISTS',
          message: 'Initial owner setup has already been completed.',
        },
      });
    }

    await createSession(user.id, res);

    return res.status(201).json({
      message: 'Owner account created successfully.',
      user,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Login.
 */
authRouter.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const parsed = credentialsSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid email or password format.',
        },
      });
    }

    const user = await prisma.user.findUnique({
      where: {
        email: parsed.data.email.toLowerCase(),
      },
    });

    if (
      !user ||
      !user.isActive ||
      !(await verifyPassword(
        parsed.data.password,
        user.passwordHash,
      ))
    ) {
      return res.status(401).json({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Email or password is incorrect.',
        },
      });
    }

    await createSession(user.id, res);

    return res.json({
      message: 'Login successful.',
      user: {
        id: user.id,
        email: user.email,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Get current authenticated user.
 */
authRouter.get('/me', requireAuth, async (_req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: {
        id: res.locals.userId,
      },
      select: {
        id: true,
        email: true,
        createdAt: true,
      },
    });

    if (!user) {
      clearSessionCookie(res);

      return res.status(401).json({
        error: {
          code: 'USER_NOT_FOUND',
          message: 'The account is unavailable.',
        },
      });
    }

    return res.json({ user });
  } catch (error) {
    next(error);
  }
});

/**
 * Logout and revoke session.
 */
authRouter.post('/logout', async (req, res, next) => {
  try {
    const token = getCookie(req, COOKIE_NAME);

    if (token) {
      await prisma.session.updateMany({
        where: {
          tokenHash: tokenHash(token),
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      });
    }

    clearSessionCookie(res);

    return res.json({
      message: 'Logged out successfully.',
    });
  } catch (error) {
    next(error);
  }
});
