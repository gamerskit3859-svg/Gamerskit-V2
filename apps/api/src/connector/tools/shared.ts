import mongoose from "mongoose";
import { AiToolError } from "../../ai/errors.js";
import { escapeRegex } from "../../lib/escape-regex.js";
import { CategoryModel } from "../../models/Category.js";
import { OrderModel } from "../../models/Order.js";
import { ProductModel } from "../../models/Product.js";

/**
 * People say "GK-1234" or a product's name, not a database id. Anything that
 * fits more than one record is refused rather than guessed at.
 */
export async function findOrderId(given: string): Promise<string> {
  const value = given.trim().replace(/^#/, "");
  const order = await OrderModel.findOne(
    mongoose.isValidObjectId(value) && value.length === 24
      ? { _id: value }
      : { orderNumber: { $regex: `^${escapeRegex(value)}$`, $options: "i" } },
  )
    .select("_id")
    .lean();
  if (!order) throw new AiToolError(`No order "${given}". Look it up with listOrders.`);
  return String(order._id);
}

export type FoundProduct = {
  _id: unknown;
  title: string;
  slug: string;
  price: number;
  compareAtPrice?: number | null;
  stock?: number;
  isActive?: boolean;
  variants?: Array<{
    name: string;
    options: Array<{ value: string; stock?: number; price?: number; sku?: string; image?: string }>;
  }>;
} & Record<string, unknown>;

export async function findProduct(given: string): Promise<FoundProduct> {
  const value = given.trim();
  const byId =
    mongoose.isValidObjectId(value) && value.length === 24
      ? await ProductModel.findById(value).lean<FoundProduct>()
      : await ProductModel.findOne({ slug: value }).lean<FoundProduct>();
  if (byId) return byId;
  const named = await ProductModel.find({
    title: { $regex: `^${escapeRegex(value)}$`, $options: "i" },
  })
    .limit(2)
    .lean<FoundProduct[]>();
  if (named.length === 1) return named[0];
  throw new AiToolError(
    named.length > 1
      ? `More than one product is called "${given}". Use the id from searchProduct.`
      : `No product "${given}". Find its id with searchProduct.`,
  );
}

export async function findCategory(given: string) {
  const value = given.trim();
  const found = await CategoryModel.find(
    mongoose.isValidObjectId(value) && value.length === 24
      ? { _id: value }
      : { $or: [{ slug: value }, { name: { $regex: `^${escapeRegex(value)}$`, $options: "i" } }] },
  )
    .limit(2)
    .lean();
  if (found.length === 1) return found[0];
  throw new AiToolError(
    found.length > 1
      ? `More than one category is called "${given}". Use its id from listCategories.`
      : `No category "${given}". See listCategories.`,
  );
}

/** The parts of `record` named in `changes`, as they are now. */
export function valuesBefore(record: Record<string, unknown>, changes: Record<string, unknown>) {
  return Object.fromEntries(Object.keys(changes).map((key) => [key, record[key] ?? null]));
}

export const taka = (amount: number) => `৳${Math.round(amount).toLocaleString("en-US")}`;
