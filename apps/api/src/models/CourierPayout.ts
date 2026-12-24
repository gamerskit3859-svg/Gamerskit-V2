import mongoose, { Schema } from "mongoose";

/** A Steadfast payout whose parcels have been matched to the shop's orders. */
const CourierPayoutSchema = new Schema(
  {
    payoutId: { type: String, required: true, unique: true, index: true },
    // Steadfast's status when it was matched; a changed one means match again.
    status: { type: String },
    parcels: { type: Number, default: 0 },
    problems: { type: Number, default: 0 },
    // The money, kept so a month can be added up without asking Steadfast again.
    amount: { type: Number },
    paidAt: { type: Date, index: true },
    cashCollected: { type: Number },
    charges: { type: Number },
    checkedAt: { type: Date, required: true },
  },
  { timestamps: true },
);

export const CourierPayoutModel =
  mongoose.models.CourierPayout ?? mongoose.model("CourierPayout", CourierPayoutSchema);
