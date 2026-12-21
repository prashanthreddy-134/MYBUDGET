
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  sessionFindUnique: vi.fn(),
  sessionUpdateMany: vi.fn(),
  verifyPassword: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: {
      findUnique: mocks.userFindUnique,
    },
    session: {
      findUnique: mocks.sessionFindUnique,
      updateMany: mocks.sessionUpdateMany,
    },
  },
}));

vi.mock('../security/password.js', () => ({
  hashPassword: vi.fn(),
  verifyPassword: mocks.verifyPassword,
}));

import { app } from '../app.js';

describe('Authentication routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects invalid login input', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'invalid-email',
        password: 'short',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
  });

  it('rejects incorrect credentials', async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: 'user-1',
      email: 'owner@example.com',
      passwordHash: 'stored-hash',
      isActive: true,
    });

    mocks.verifyPassword.mockResolvedValue(false);

    const response = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'owner@example.com',
        password: 'WrongPassword123!',
      });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rejects access to the current-user route without a session', async () => {
    const response = await request(app)
      .get('/api/auth/me');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects protected finance routes without authentication', async () => {
    const response = await request(app)
      .get('/api/finance/accounts');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('clears the session cookie during logout', async () => {
    const response = await request(app)
      .post('/api/auth/logout');

    expect(response.status).toBe(200);
    expect(response.body.message).toBe('Logged out successfully.');

    const cookies = response.headers['set-cookie'];

    const cookieHeader = Array.isArray(cookies)
      ? cookies.join('; ')
      : cookies ?? '';

    expect(cookieHeader).toContain('mybudget_session=');

    expect(
      /Expires=Thu, 01 Jan 1970/i.test(cookieHeader),
    ).toBe(true);
  });
});
