import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
  },
}));

import { app } from '../app.js';

describe('API application', () => {
  beforeEach(() => {
    mocks.queryRaw.mockReset();
  });

  it('returns healthy status when database is connected', async () => {
    mocks.queryRaw.mockResolvedValue([{ result: 1 }]);

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.database).toBe('connected');
  });

  it('returns 503 when database is unavailable', async () => {
    mocks.queryRaw.mockRejectedValue(new Error('Database unavailable'));

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const response = await request(app).get('/api/health');

      expect(response.status).toBe(503);
      expect(response.body.status).toBe('error');
      expect(response.body.database).toBe('disconnected');
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('returns 404 for an unknown route', async () => {
    const response = await request(app).get('/api/not-a-real-route');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('includes a request ID in responses', async () => {
    mocks.queryRaw.mockResolvedValue([{ result: 1 }]);

    const response = await request(app).get('/api/health');

    expect(response.headers['x-request-id']).toBeDefined();
  });

  it('does not expose the Express technology header', async () => {
    mocks.queryRaw.mockResolvedValue([{ result: 1 }]);

    const response = await request(app).get('/api/health');

    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});
