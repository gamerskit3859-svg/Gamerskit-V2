import mongoose from "mongoose";
import { OrderModel, TERMINAL_ORDER_STATUSES } from "../models/Order.js";
import { DamagedItemModel } from "../models/DamagedItem.js";
import { ProductModel } from "../models/Product.js";
import { StockMoveModel, type StockReason } from "../models/StockMove.js";
import { hasVariants, variantStock, type VariantGroup } from "./variants.js";

/** The chosen options, by group name: `{ Size: "M" }`. */
export type Selection = Record<string, string>;

export type StockLine = {
  productId: string;
  selected: Selection;
  /** Units to add, or to take away when negative. */
  change: number;
  unitCost?: number;
};

export type StockContext = {
  reason: StockReason;
  note?: string;
  orderId?: unknown;
  orderNumber?: string;
  byEmail?: string;
};

type StockedProduct = {
  _id: unknown;
  title: string;
  stock?: number;
  buyingPrice?: number;
  variants?: VariantGroup[];
};

type OrderLine = {
  productId?: unknown;
  custom?: unknown;
  quantity?: unknown;
  selectedVariants?: unknown;
};

/**
 * selectedVariants is a Mongoose Map on hydrated docs and a plain object on
 * lean reads and request bodies.
 */
export function toSelection(value: unknown): Selection {
  if (!value || typeof value !== "object") return {};
  const entries = value instanceof Map ? [...value.entries()] : Object.entries(value);
  return Object.fromEntries(entries.map(([key, val]) => [String(key), String(val)]));
}

export function selectionKey(selected: Selection): string {
  return JSON.stringify(Object.entries(selected).sort(([a], [b]) => a.localeCompare(b)));
}

/** The product's options that a selection names. */
function matchOptions(product: StockedProduct, selected: Selection) {
  return (product.variants ?? []).flatMap((group) => {
    const option = group.options?.find(
      (entry) => String(entry.value) === selected[String(group.name ?? "")],
    );
    return option
      ? [{ group: String(group.name), value: String(option.value), stock: option.stock ?? 0 }]
      : [];
  });
}

/** "Size: M". A size saved as "M = Chest 38, Length 27" is known to people as "M". */
export function optionText(options: Array<{ group: string; value: string }>): string {
  return options
    .map(({ group, value }) => `${group.replace(/[\s:]+$/, "")}: ${value.split("=")[0].trim()}`)
    .join(", ");
}

/**
 * The one way stock changes: adds or takes away, never overwrites, so an order
 * placed at the same moment keeps its own change, and writes the history.
 *
 * A line that names no option of a product with options has nothing to move.
 */
export async function moveStock(lines: StockLine[], about: StockContext): Promise<void> {
  const merged = new Map<string, StockLine>();
  for (const line of lines) {
    if (!mongoose.isValidObjectId(line.productId)) continue;
    const key = `${line.productId}|${selectionKey(line.selected)}`;
    const known = merged.get(key);
    merged.set(key, known ? { ...known, change: known.change + line.change } : line);
  }
  const wanted = [...merged.values()].filter((line) => line.change !== 0);
  if (wanted.length === 0) return;

  const products = await ProductModel.find({ _id: { $in: wanted.map((line) => line.productId) } })
    .select("title stock variants")
    .lean<StockedProduct[]>();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const moves = await Promise.all(
    wanted.map(async (line) => {
      const product = byId.get(String(line.productId));
      if (!product) return null; // deleted since
      const options = matchOptions(product, line.selected);
      if (hasVariants(product) && options.length === 0) return null;

      const inc: Record<string, number> = { stock: line.change * Math.max(1, options.length) };
      const arrayFilters = options.flatMap((option, i) => {
        inc[`variants.$[g${i}].options.$[o${i}].stock`] = line.change;
        return [{ [`g${i}.name`]: option.group }, { [`o${i}.value`]: option.value }];
      });
      const updated = await ProductModel.findOneAndUpdate(
        { _id: product._id },
        { $inc: inc },
        { new: true, ...(arrayFilters.length ? { arrayFilters } : {}) },
      ).lean<StockedProduct | null>();
      if (!updated) return null;

      // The product's own number is the sum of its options. Older changes only
      // touched one of the two, so put it right in passing.
      if (hasVariants(updated) && updated.stock !== variantStock(updated.variants)) {
        await ProductModel.updateOne(
          { _id: updated._id, stock: updated.stock },
          { $set: { stock: variantStock(updated.variants) } },
        );
      }
      return {
        ...about,
        productId: product._id,
        title: product.title,
        option: optionText(options),
        change: line.change,
        after: matchOptions(updated, line.selected)[0]?.stock ?? updated.stock ?? 0,
        unitCost: line.unitCost,
      };
    }),
  );
  const done = moves.filter((move) => move !== null);
  if (done.length > 0) await StockMoveModel.insertMany(done);
}

/** What one option (or a product without options) has now. Null: no such option. */
export function stockOf(product: StockedProduct, selected: Selection): number | null {
  if (!hasVariants(product)) return product.stock ?? 0;
  return matchOptions(product, selected)[0]?.stock ?? null;
}

/** Records what an edit on the product page did to the stock. */
export async function recordEditedStock(
  before: StockedProduct | null,
  after: StockedProduct,
  byEmail?: string,
): Promise<void> {
  const read = (product: StockedProduct | null) => {
    const units = new Map<string, number>();
    if (!product) return units;
    if (!hasVariants(product)) return units.set("", product.stock ?? 0);
    for (const group of product.variants ?? []) {
      for (const option of group.options ?? []) {
        units.set(
          optionText([{ group: String(group.name), value: String(option.value) }]),
          option.stock ?? 0,
        );
      }
    }
    return units;
  };
  const old = read(before);
  const now = read(after);
  const moves = [...new Set([...old.keys(), ...now.keys()])].flatMap((option) => {
    const change = (now.get(option) ?? 0) - (old.get(option) ?? 0);
    if (change === 0) return [];
    return [
      {
        productId: after._id,
        title: after.title,
        option,
        change,
        after: now.get(option) ?? 0,
        reason: "edited" as const,
        note: before ? undefined : "New product",
        byEmail,
      },
    ];
  });
  if (moves.length > 0) await StockMoveModel.insertMany(moves);
}

/** An order's lines as stock lines. Custom lines never moved stock. */
export function orderStockLines(items: OrderLine[], sign: 1 | -1): StockLine[] {
  return items
    .filter((line) => line.productId && line.custom !== true)
    .map((line) => ({
      productId: String(line.productId),
      selected: toSelection(line.selectedVariants),
      change: sign * Number(line.quantity ?? 0),
    }));
}

/**
 * Where the items of a cancelled or returned order went: "waiting" until
 * someone says. Unset while the order is going ahead, and on orders that ended
 * before this was tracked.
 */
export type ItemsBack = "waiting" | "stock" | "damaged";

type EndedOrder = {
  _id: unknown;
  orderNumber: string;
  items: OrderLine[];
  itemsBack?: ItemsBack | null;
};

/**
 * Carries out a change of `itemsBack` that has already been saved on the order,
 * undoing whatever the previous answer did.
 */
export async function settleOrderItems(
  order: EndedOrder,
  next: ItemsBack | null,
  { reopened = false, status, byEmail }: { reopened?: boolean; status?: string; byEmail?: string },
): Promise<void> {
  const was = order.itemsBack ?? null;
  if (was === next) return;
  const about = { orderId: order._id, orderNumber: order.orderNumber, byEmail };

  if (was === "damaged") await DamagedItemModel.deleteMany({ orderId: order._id });
  if (was === "stock") {
    await moveStock(orderStockLines(order.items, -1), {
      ...about,
      reason: reopened ? "reopened" : "returned_damaged",
    });
  }
  if (next === "stock") {
    await moveStock(orderStockLines(order.items, 1), {
      ...about,
      reason: status === "cancelled" ? "cancelled" : "returned",
    });
  }
  if (next === "damaged") {
    const lines = orderStockLines(order.items, 1);
    const products = await ProductModel.find({ _id: { $in: lines.map((line) => line.productId) } })
      .select("title stock buyingPrice variants")
      .lean<StockedProduct[]>();
    const byId = new Map(products.map((product) => [String(product._id), product]));
    const lost = lines.flatMap((line) => {
      const product = byId.get(line.productId);
      return product
        ? [{ line, product, option: optionText(matchOptions(product, line.selected)) }]
        : [];
    });
    await DamagedItemModel.insertMany(
      lost.map(({ line, product, option }) => ({
        productId: product._id,
        title: product.title,
        option,
        quantity: line.change,
        unitCost: product.buyingPrice ?? 0,
        totalCost: (product.buyingPrice ?? 0) * line.change,
        reason: `Returned order ${order.orderNumber}`,
        orderId: order._id,
      })),
    );
    // Taken back out above, so that line already tells the story.
    if (was !== "stock") {
      await StockMoveModel.insertMany(
        lost.map(({ line, product, option }) => ({
          ...about,
          productId: product._id,
          title: product.title,
          option,
          change: 0,
          after: stockOf(product, line.selected) ?? 0,
          reason: "returned_damaged",
        })),
      );
    }
  }
}

/** Units per product, and per option as "Size|M". */
export type UnitTally = Record<string, { total: number; options: Record<string, number> }>;

/** Adds up what the matching orders contain. */
export async function tallyOrderUnits(match: Record<string, unknown>): Promise<UnitTally> {
  const rows = await OrderModel.aggregate<{
    _id: { product: unknown; selected?: Record<string, string> };
    units: number;
  }>([
    { $match: match },
    { $unwind: "$items" },
    { $match: { "items.productId": { $ne: null }, "items.custom": { $ne: true } } },
    {
      $group: {
        _id: { product: "$items.productId", selected: "$items.selectedVariants" },
        units: { $sum: "$items.quantity" },
      },
    },
  ]);
  const tally: UnitTally = {};
  for (const row of rows) {
    const entry = (tally[String(row._id.product)] ??= { total: 0, options: {} });
    entry.total += row.units;
    for (const [group, value] of Object.entries(toSelection(row._id.selected))) {
      const key = `${group}|${value}`;
      entry.options[key] = (entry.options[key] ?? 0) + row.units;
    }
  }
  return tally;
}

/**
 * Ordered, but still on the shelf: not finished and not handed to the courier.
 * The stock number already left these out, so a shelf count has to as well.
 */
export const NOT_SENT_YET = {
  status: { $nin: TERMINAL_ORDER_STATUSES },
  courier: null,
};
