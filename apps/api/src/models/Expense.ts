import mongoose, { Schema } from "mongoose";

/** What money was spent on. The admin shows a label for each. */
export const EXPENSE_TYPES = [
  "ads",
  "salary",
  "packaging",
  "delivery", // anything but Steadfast, whose charges come off its payouts
  "bills", // rent, electricity, phone, software
  "other",
  // These leave the till without being a cost of the business:
  "stock", // a cost only once the goods sell
  "owner", // taken home
] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

/** Money that moved, but does not lower the profit. */
export const NOT_A_COST: ExpenseType[] = ["stock", "owner"];

const spent = {
  type: { type: String, enum: [...EXPENSE_TYPES], required: true },
  amount: { type: Number, required: true, min: 0 },
  note: { type: String, default: "" },
};

const ExpenseSchema = new Schema(
  {
    ...spent,
    // The Dhaka day it was spent, YYYY-MM-DD.
    day: { type: String, required: true, index: true },
    // Set on entries the shop writes itself, so none is written twice.
    key: { type: String, unique: true, sparse: true },
    monthly: { type: Boolean },
    byEmail: { type: String },
  },
  { timestamps: true },
);

/** Rent, a salary: written into the expenses once a month. */
const MonthlyExpenseSchema = new Schema(
  {
    ...spent,
    dayOfMonth: { type: Number, required: true, min: 1, max: 31 },
    // The next month to write, YYYY-MM.
    nextMonth: { type: String, required: true },
  },
  { timestamps: true },
);

export const ExpenseModel =
  mongoose.models.Expense ?? mongoose.model("Expense", ExpenseSchema);
export const MonthlyExpenseModel =
  mongoose.models.MonthlyExpense ?? mongoose.model("MonthlyExpense", MonthlyExpenseSchema);
