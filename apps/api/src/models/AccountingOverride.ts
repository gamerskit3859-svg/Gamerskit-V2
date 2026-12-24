import mongoose, { Schema } from "mongoose";

/**
 * Expenses as the Accounting page kept them before each had its own day: typed
 * in as totals for a whole date range. Nothing writes these any more. What is
 * here is moved into the dated list once, see lib/old-expenses.ts.
 *
 * `rangeKey` is `YYYY-MM-DD..YYYY-MM-DD`.
 */
const CustomExpenseSchema = new Schema(
  {
    id: { type: String, required: true },
    label: { type: String, required: true, default: "" },
    value: { type: Number, required: true, default: 0, min: 0 },
  },
  { _id: false },
);

const AccountingOverrideSchema = new Schema(
  {
    rangeKey: { type: String, required: true, unique: true, index: true },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    // Money In
    shippingCharged: { type: Number, default: 0, min: 0 },
    refunds: { type: Number, default: 0, min: 0 },
    // Money Out
    shippingExpense: { type: Number, default: 0, min: 0 },
    ads: { type: Number, default: 0, min: 0 },
    salaries: { type: Number, default: 0, min: 0 },
    other: { type: Number, default: 0, min: 0 },
    customExpenses: { type: [CustomExpenseSchema], default: [] },
    notes: { type: String, default: "" },
    // When its amounts went into the dated expenses, or were left out for good.
    settledAt: { type: Date },
  },
  { timestamps: true },
);

export const AccountingOverrideModel =
  mongoose.models.AccountingOverride ??
  mongoose.model("AccountingOverride", AccountingOverrideSchema);
