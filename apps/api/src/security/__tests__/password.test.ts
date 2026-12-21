import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../password.js';

describe('Password security', () => {
  it('creates a valid scrypt password hash', async () => {
    const hash = await hashPassword('StrongPassword123!');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('StrongPassword123!', hash)).toBe(true);
  });

  it('generates different hashes for the same password', async () => {
    const first = await hashPassword('StrongPassword123!');
    const second = await hashPassword('StrongPassword123!');
    expect(first).not.toBe(second);
  });

  it('rejects an incorrect password', async () => {
    const hash = await hashPassword('StrongPassword123!');
    expect(await verifyPassword('WrongPassword123!', hash)).toBe(false);
  });

  it('rejects malformed password hashes', async () => {
    expect(await verifyPassword('password', 'invalid-hash')).toBe(false);
    expect(await verifyPassword('password', '')).toBe(false);
  });
});
