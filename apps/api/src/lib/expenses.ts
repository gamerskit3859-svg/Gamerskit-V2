import {
  ExpenseModel,
  MonthlyExpenseModel,
  NOT_A_COST,
  type ExpenseType,
} from "../models/Expense.js";
import { dhakaOrderDateKey } from "./timezone.js";

/** The 31st becomes the last day in months that have no 31st. */
export function dayInMonth(month: string, dayOfMonth: number): string {
  const [year, number] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return `${month}-${String(Math.min(dayOfMonth, last)).padStart(2, "0")}`;
}

export function monthAfter(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
}

/** Write a monthly expense for every month whose day has come. */
export async function addDueExpenses(today = dhakaOrderDateKey()): Promise<void> {
  for (const entry of await MonthlyExpenseModel.find().lean()) {
    let month = entry.nextMonth as string;
    for (; dayInMonth(month, entry.dayOfMonth) <= today; month = monthAfter(month)) {
      const key = `monthly:${entry._id}:${month}`;
      // The key keeps two pages opened at once from writing the month twice.
      await ExpenseModel.updateOne(
        { key },
        {
          $setOnInsert: {
            type: entry.type,
            amount: entry.amount,
            note: entry.note,
            day: dayInMonth(month, entry.dayOfMonth),
            monthly: true,
          },
        },
        { upsert: true },
      ).catch((err: { code?: number }) => {
        if (err.code !== 11000) throw err;
      });
      // Moved on month by month, so one that was deleted does not come back.
      await MonthlyExpenseModel.updateOne(
        { _id: entry._id, nextMonth: month },
        { $set: { nextMonth: monthAfter(month) } },
      );
    }
  }
}

export type SpentRow = { type: ExpenseType; amount: number; day: string };

/** Totals by type, the largest first, split by whether they lower the profit. */
export function addUp(rows: SpentRow[]) {
  const totals = new Map<ExpenseType, number>();
  for (const row of rows) totals.set(row.type, (totals.get(row.type) ?? 0) + row.amount);
  const all = [...totals]
    .map(([type, total]) => ({ type, total }))
    .sort((a, b) => b.total - a.total);
  const costs = all.filter((row) => !NOT_A_COST.includes(row.type));
  return {
    costs,
    costsTotal: costs.reduce((sum, row) => sum + row.total, 0),
    notCosts: all.filter((row) => NOT_A_COST.includes(row.type)),
  };
}
