import mongoose, { Schema } from "mongoose";

/** Why a product's stock changed. The admin shows a label for each. */
export const STOCK_REASONS = [
  "order", // a customer ordered it
  "order_edit", // the items of an order were changed
  "cancelled", // the order was cancelled, so it never left
  "returned", // it came back and can be sold again
  "returned_damaged", // it came back broken: nothing is added
  "reopened", // a cancelled or returned order is going ahead after all
  "arrived", // new stock came in
  "count", // the shelf was counted
  "adjusted", // changed by hand on the product list
  "edited", // changed on the product's edit page
  "damaged", // written off
] as const;

export type StockReason = (typeof STOCK_REASONS)[number];

/** One line of the stock history. Never changed once written. */
const StockMoveSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    title: { type: String, required: true },
    // "Size: M", or empty for a product without options.
    option: { type: String, default: "" },
    change: { type: Number, required: true },
    // What was left of this option (or product) afterwards.
    after: { type: Number, required: true },
    reason: { type: String, enum: [...STOCK_REASONS], required: true },
    note: { type: String },
    orderId: { type: Schema.Types.ObjectId, ref: "Order" },
    orderNumber: { type: String },
    // What one unit cost, for stock that arrived.
    unitCost: { type: Number },
    byEmail: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

StockMoveSchema.index({ productId: 1, createdAt: -1 });
StockMoveSchema.index({ createdAt: -1 });

export const StockMoveModel =
  mongoose.models.StockMove ?? mongoose.model("StockMove", StockMoveSchema);
