/** Monetary values are integer minor units (paise for INR). */
export function calculateBalance(openingBalance:number,income:number,expenses:number):number {
  for (const value of [openingBalance,income,expenses]) if (!Number.isSafeInteger(value)) throw new Error('Money values must be safe integer minor units.');
  return openingBalance + income - expenses;
}
export function calculateSavingsRate(netSavings:number,totalIncome:number):number { return totalIncome===0?0:(netSavings/totalIncome)*100; }
export function calculateBudgetRemaining(limit:number,eligibleExpenses:number):number { return limit-eligibleExpenses; }
