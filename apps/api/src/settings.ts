
import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from './lib/prisma.js';
import { requireAuth } from './auth.js';

export const settingsRouter = Router();

settingsRouter.use(requireAuth);

const notificationSchema = z.object({
  billReminders: z.boolean().optional(),
  paymentAlerts: z.boolean().optional(),
});

const settingsSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional(),
  defaultCurrency: z.string().trim().regex(/^[A-Z]{3}$/).optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']).optional(),
  notifications: notificationSchema.optional(),
}).refine(data => Object.keys(data).length > 0, {
  message: 'Provide at least one setting to update.',
});

function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function isValidCurrency(currency: string): boolean {
  try {
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    });
    return true;
  } catch {
    return false;
  }
}

function serializeSettings(settings: {
  id: string;
  userId: string;
  defaultCurrency: string;
  timezone: string;
  theme: string;
  preferences: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  const preferences =
    settings.preferences &&
    typeof settings.preferences === 'object' &&
    !Array.isArray(settings.preferences)
      ? settings.preferences as Record<string, unknown>
      : {};

  const notifications =
    preferences.notifications &&
    typeof preferences.notifications === 'object' &&
    !Array.isArray(preferences.notifications)
      ? preferences.notifications as Record<string, unknown>
      : {};

  return {
    defaultCurrency: settings.defaultCurrency,
    timezone: settings.timezone,
    theme: settings.theme,
    dateFormat:
      typeof preferences.dateFormat === 'string'
        ? preferences.dateFormat
        : 'DD/MM/YYYY',
    notifications: {
      billReminders: notifications.billReminders !== false,
      paymentAlerts: notifications.paymentAlerts !== false,
    },
    updatedAt: settings.updatedAt,
  };
}

// GET /api/settings
settingsRouter.get('/', async (_req, res, next) => {
  try {
    const settings = await prisma.appSettings.upsert({
      where: { userId: res.locals.userId },
      create: {
        userId: res.locals.userId,
        defaultCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        theme: 'dark',
        preferences: {
          dateFormat: 'DD/MM/YYYY',
          notifications: {
            billReminders: true,
            paymentAlerts: true,
          },
        },
      },
      update: {},
    });

    return res.json({ settings: serializeSettings(settings) });
  } catch (error) {
    next(error);
  }
});

// PATCH /api/settings
settingsRouter.patch('/', async (req, res, next) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid settings.',
          details: parsed.error.flatten(),
        },
      });
    }

    const input = parsed.data;

    if (
      input.defaultCurrency &&
      !isValidCurrency(input.defaultCurrency)
    ) {
      return res.status(400).json({
        error: {
          code: 'INVALID_CURRENCY',
          message: 'Provide a valid ISO 4217 currency code.',
        },
      });
    }

    if (input.timezone && !isValidTimezone(input.timezone)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_TIMEZONE',
          message: 'Provide a valid IANA time zone.',
        },
      });
    }

    const existing = await prisma.appSettings.findUnique({
      where: { userId: res.locals.userId },
    });

    const oldPreferences =
      existing?.preferences &&
      typeof existing.preferences === 'object' &&
      !Array.isArray(existing.preferences)
        ? existing.preferences as Record<string, Prisma.JsonValue>
        : {};

    const oldNotifications =
      oldPreferences.notifications &&
      typeof oldPreferences.notifications === 'object' &&
      !Array.isArray(oldPreferences.notifications)
        ? oldPreferences.notifications as Record<string, Prisma.JsonValue>
        : {};

    const preferences: Prisma.InputJsonObject = {
      ...oldPreferences,
      ...(input.dateFormat
        ? { dateFormat: input.dateFormat }
        : {}),
      ...(input.notifications
        ? {
            notifications: {
              ...oldNotifications,
              ...input.notifications,
            },
          }
        : {}),
    };

    const settings = await prisma.appSettings.upsert({
      where: { userId: res.locals.userId },
      create: {
        userId: res.locals.userId,
        defaultCurrency: input.defaultCurrency ?? 'INR',
        timezone: input.timezone ?? 'Asia/Kolkata',
        theme: input.theme ?? 'dark',
        preferences,
      },
      update: {
        ...(input.defaultCurrency
          ? { defaultCurrency: input.defaultCurrency }
          : {}),
        ...(input.timezone ? { timezone: input.timezone } : {}),
        ...(input.theme ? { theme: input.theme } : {}),
        ...(input.dateFormat || input.notifications
          ? { preferences }
          : {}),
      },
    });

    return res.json({
      message: 'Settings saved successfully.',
      settings: serializeSettings(settings),
    });
  } catch (error) {
    next(error);
  }
});
