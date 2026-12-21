import { describe, expect, it } from 'vitest';
import {
  calculateBalance,
  calculateSavingsRate,
  calculateBudgetRemaining,
} from '../index.js';

describe('Financial calculations', () => {
  it('calculates balance using integer minor units', () => {
    expect(calculateBalance(100000, 25000, 15000)).toBe(110000);
  });

  it('supports negative opening balances', () => {
    expect(calculateBalance(-5000, 2000, 1000)).toBe(-4000);
  });

  it('rejects unsafe integer inputs', () => {
    expect(() => calculateBalance(Number.MAX_SAFE_INTEGER + 1, 0, 0))
      .toThrow('Money values must be safe integer minor units.');
  });

  it('calculates savings rate', () => {
    expect(calculateSavingsRate(2500, 10000)).toBe(25);
  });

  it('returns zero savings rate when income is zero', () => {
    expect(calculateSavingsRate(0, 0)).toBe(0);
  });

  it('calculates remaining budget', () => {
    expect(calculateBudgetRemaining(10000, 3500)).toBe(6500);
  });

  it('allows overspending to produce a negative remaining budget', () => {
    expect(calculateBudgetRemaining(5000, 7000)).toBe(-2000);
  });
});
