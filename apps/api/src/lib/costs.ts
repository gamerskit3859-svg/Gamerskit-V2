import { OrderModel } from "../models/Order.js";
import { ProductModel } from "../models/Product.js";

type CostLine = { productId?: unknown; custom?: unknown; unitCost?: number | null };

/**
 * Note on each order line what the shop paid for one, so a later change of the
 * buying price leaves the profit on old sales alone. Lines already on the order
 * keep the cost they had. No buying price yet: left empty, not ৳0.
 */
export async function withUnitCosts<T extends CostLine>(
  items: T[],
  before: CostLine[] = [],
): Promise<Array<T & { unitCost?: number }>> {
  const costs = new Map<string, number>();
  const ids = items.flatMap((line) =>
    line.productId && !line.custom ? [String(line.productId)] : [],
  );
  for (const product of await ProductModel.find({ _id: { $in: ids } })
    .select("buyingPrice")
    .lean()) {
    costs.set(String(product._id), Number(product.buyingPrice) || 0);
  }
  for (const line of before) {
    if (line.productId && line.unitCost) costs.set(String(line.productId), line.unitCost);
  }
  return items.map((line) => ({
    ...line,
    unitCost: (!line.custom && costs.get(String(line.productId))) || undefined,
  }));
}

/**
 * Orders from before costs were noted, and products whose buying price was
 * missing when they sold, take the buying price the product has now.
 */
export async function fillMissingCosts(): Promise<void> {
  const missing = { productId: { $ne: null }, unitCost: null };
  const ids = await OrderModel.distinct("items.productId", { items: { $elemMatch: missing } });
  if (ids.length === 0) return;
  const products = await ProductModel.find({ _id: { $in: ids }, buyingPrice: { $gt: 0 } })
    .select("buyingPrice")
    .lean();
  if (products.length === 0) return;
  await OrderModel.bulkWrite(
    products.map((product) => ({
      updateMany: {
        filter: { items: { $elemMatch: { productId: product._id, unitCost: null } } },
        update: { $set: { "items.$[line].unitCost": product.buyingPrice } },
        arrayFilters: [{ "line.productId": product._id, "line.unitCost": null }],
        timestamps: false,
      },
    })),
  );
}
