import { z } from "zod";
import { CouponModel } from "../models/Coupon.js";
import { addUtcDays, dhakaDayStartUtc } from "./timezone.js";

type StoredCoupon = {
  code: string;
  type: "percent" | "fixed";
  value: number;
  minOrder?: number;
  maxRedemptions?: number;
  redeemed?: number;
  startsAt?: Date | null;
  endsAt?: Date | null;
};

/** A refusal in words the shopper can read. */
export class CouponError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** The coupon and what it takes off. The one place that decides whether it counts. */
export async function applyCoupon(typed: string, subtotal: number) {
  const code = typed.trim().toUpperCase();
  if (!code) throw new CouponError("Enter a coupon code.");
  const coupon = await CouponModel.findOne({ code, active: true }).lean<StoredCoupon>();
  if (!coupon) throw new CouponError("This coupon code isn't valid.", 404);

  const now = new Date();
  if (coupon.startsAt && coupon.startsAt > now) {
    throw new CouponError("This coupon isn't active yet.");
  }
  if (coupon.endsAt && coupon.endsAt < now) throw new CouponError("This coupon has expired.");
  if (coupon.maxRedemptions && (coupon.redeemed ?? 0) >= coupon.maxRedemptions) {
    throw new CouponError("This coupon has been fully used.");
  }
  if (coupon.minOrder && subtotal < coupon.minOrder) {
    throw new CouponError(
      `This coupon needs an order of at least ৳${coupon.minOrder.toLocaleString("en-US")}.`,
    );
  }
  const off =
    coupon.type === "percent" ? Math.round((subtotal * coupon.value) / 100) : coupon.value;
  return {
    code: coupon.code,
    type: coupon.type,
    value: coupon.value,
    discount: Math.min(off, subtotal),
  };
}

// The admin picks whole days in Bangladesh, so the last one counts to its end.
// null takes the date off again.
const day = z.string().date("Use a date like 2026-12-31.");
const firstDay = day.nullable().transform((value) => value && dhakaDayStartUtc(value));
const lastDay = day
  .nullable()
  .transform((value) => value && new Date(addUtcDays(dhakaDayStartUtc(value), 1).getTime() - 1));

const couponFields = z.object({
  code: z.string().trim().min(2, "A coupon code needs at least 2 characters.").max(40),
  type: z.enum(["percent", "fixed"]),
  value: z.number().min(0),
  minOrder: z.number().min(0).optional(),
  maxRedemptions: z.number().int().min(0).optional(),
  startsAt: firstDay.optional(),
  endsAt: lastDay.optional(),
  active: z.boolean().optional(),
});
const notOverAll = (coupon: { type?: string; value?: number }) =>
  coupon.type !== "percent" || (coupon.value ?? 0) <= 100;
const overAll = { message: "A percent coupon cannot be more than 100." };

export const newCouponSchema = couponFields.refine(notOverAll, overAll);
export const couponPatchSchema = couponFields.partial().refine(notOverAll, overAll);
