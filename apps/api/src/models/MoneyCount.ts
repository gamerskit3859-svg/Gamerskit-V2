import mongoose, { Schema } from "mongoose";

const RowSchema = new Schema(
  {
    name: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/**
 * What the owner really found in the bank, bKash and the drawer, and what the
 * shop owes. Every count is kept; the newest one is the current one.
 */
const MoneyCountSchema = new Schema(
  {
    accounts: { type: [RowSchema], default: [] },
    owed: { type: [RowSchema], default: [] },
    byEmail: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
MoneyCountSchema.index({ createdAt: -1 });

export const MoneyCountModel =
  mongoose.models.MoneyCount ?? mongoose.model("MoneyCount", MoneyCountSchema);
