import { Router } from "express";
import { z } from "zod";
import { NON_REVENUE_ORDER_STATUSES, OrderModel } from "../models/Order.js";
import { ProductModel } from "../models/Product.js";
import { StockMoveModel } from "../models/StockMove.js";
import { adminRequired } from "../lib/auth.js";
import { setPrivateNoStore } from "../lib/http.js";
import { NOT_SENT_YET, moveStock, stockOf, tallyOrderUnits, type Selection } from "../lib/stock.js";
import { hasVariants, variantStock } from "../lib/variants.js";

const router = Router();

router.use(adminRequired);
router.use((_req, res, next) => {
  setPrivateNoStore(res);
  next();
});

const LIST_FIELDS =
  "slug title category price compareAtPrice buyingPrice stock images variants isActive isFeatured isBestSelling isNewArrival featured createdAt updatedAt";
const SOLD_DAYS = 30;
const HISTORY_PAGE = 30;

type Row = NonNullable<Parameters<typeof stockOf>[0]> & Record<string, unknown>;

const withStock = (product: Row) =>
  hasVariants(product) ? { ...product, stock: variantStock(product.variants) } : product;

/** Every product with its stock, what it sells and what is spoken for. */
router.get("/", async (_req, res) => {
  const since = new Date(Date.now() - SOLD_DAYS * 24 * 60 * 60 * 1000);
  const [products, sold, notSent, returns] = await Promise.all([
    ProductModel.find().sort({ createdAt: -1 }).select(LIST_FIELDS).lean<Row[]>(),
    tallyOrderUnits({ createdAt: { $gte: since }, status: { $nin: NON_REVENUE_ORDER_STATUSES } }),
    tallyOrderUnits(NOT_SENT_YET),
    OrderModel.find({ itemsBack: "waiting" })
      .sort({ statusChangedAt: 1 })
      .select("orderNumber status customer.name items.title items.quantity items.selectedVariants")
      .lean(),
  ]);
  res.json({ items: products.map(withStock), sold, notSent, returns });
});

const unitSchema = z.object({
  productId: z.string().regex(/^[0-9a-f]{24}$/i),
  /** The chosen option by group name; left out for a product without options. */
  selected: z.record(z.string(), z.string()).default({}),
});
const amount = z.number().int().min(-100_000).max(100_000);

async function findUnits(ids: string[]) {
  const products = await ProductModel.find({ _id: { $in: ids } })
    .select(LIST_FIELDS)
    .lean<Row[]>();
  return new Map(products.map((product) => [String(product._id), product]));
}

/** Answers with an error when a line names a product or option that is gone. */
function missingUnit(
  lines: Array<{ productId: string; selected: Selection }>,
  products: Map<string, Row>,
): string | null {
  for (const line of lines) {
    const product = products.get(line.productId);
    if (!product) return "One of these products no longer exists. Reload the page.";
    if (stockOf(product, line.selected) === null) {
      return `The options of "${product.title}" have changed. Reload the page.`;
    }
  }
  return null;
}

const adjustSchema = unitSchema.extend({ to: amount.optional(), change: amount.optional() });

/** Plus, minus or a typed number on the product list. */
router.post("/adjust", async (req, res) => {
  const parsed = adjustSchema.safeParse(req.body);
  if (!parsed.success || (parsed.data.to === undefined) === (parsed.data.change === undefined)) {
    res.status(400).json({ error: "Give a whole number." });
    return;
  }
  const { productId, selected, to, change } = parsed.data;
  const products = await findUnits([productId]);
  const problem = missingUnit([{ productId, selected }], products);
  if (problem) {
    res.status(409).json({ error: problem });
    return;
  }
  const now = stockOf(products.get(productId)!, selected)!;
  await moveStock([{ productId, selected, change: change ?? to! - now }], {
    reason: "adjusted",
    byEmail: req.user?.email,
  });
  const item = (await findUnits([productId])).get(productId);
  res.json({ item: item ? withStock(item) : null });
});

const arrivedSchema = z.object({
  lines: z
    .array(
      unitSchema.extend({
        quantity: z.number().int().min(1).max(100_000),
        /** What one cost this time. Becomes the product's buying price. */
        buyingPrice: z.number().min(0).max(10_000_000).optional(),
      }),
    )
    .min(1)
    .max(500),
  note: z.string().trim().max(200).optional(),
});

router.post("/arrived", async (req, res) => {
  const parsed = arrivedSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter how many of each arrived." });
    return;
  }
  const { lines, note } = parsed.data;
  const products = await findUnits(lines.map((line) => line.productId));
  const problem = missingUnit(lines, products);
  if (problem) {
    res.status(409).json({ error: problem });
    return;
  }
  const newPrices = new Map(
    lines.flatMap((line) =>
      line.buyingPrice !== undefined &&
      line.buyingPrice !== products.get(line.productId)!.buyingPrice
        ? [[line.productId, line.buyingPrice] as const]
        : [],
    ),
  );
  await moveStock(
    lines.map((line) => ({
      productId: line.productId,
      selected: line.selected,
      change: line.quantity,
      unitCost: line.buyingPrice ?? products.get(line.productId)!.buyingPrice,
    })),
    { reason: "arrived", note: note || undefined, byEmail: req.user?.email },
  );
  await Promise.all(
    [...newPrices].map(([id, buyingPrice]) =>
      ProductModel.updateOne({ _id: id }, { $set: { buyingPrice } }),
    ),
  );
  res.status(201).json({ units: lines.reduce((sum, line) => sum + line.quantity, 0) });
});

const countSchema = z.object({
  lines: z
    .array(unitSchema.extend({ counted: z.number().int().min(0).max(100_000) }))
    .min(1)
    .max(1000),
});

/**
 * What is really on the shelf. Units ordered but not sent yet are still lying
 * there, so they come off the count: 5 on the shelf with 2 to send is 3.
 */
router.post("/count", async (req, res) => {
  const parsed = countSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter whole numbers, 0 or more." });
    return;
  }
  const { lines } = parsed.data;
  const [products, notSent] = await Promise.all([
    findUnits(lines.map((line) => line.productId)),
    tallyOrderUnits(NOT_SENT_YET),
  ]);
  const problem = missingUnit(lines, products);
  if (problem) {
    res.status(409).json({ error: problem });
    return;
  }
  const changes = lines.map((line) => {
    const product = products.get(line.productId)!;
    const tally = notSent[line.productId];
    const [group, value] = Object.entries(line.selected)[0] ?? [];
    const waiting = hasVariants(product)
      ? (tally?.options[`${group}|${value}`] ?? 0)
      : (tally?.total ?? 0);
    return {
      productId: line.productId,
      selected: line.selected,
      change: line.counted - waiting - stockOf(product, line.selected)!,
    };
  });
  await moveStock(changes, { reason: "count", byEmail: req.user?.email });
  res.json({ counted: lines.length, changed: changes.filter((line) => line.change !== 0).length });
});

/** The stock history, newest first: of one product, or of everything. */
router.get("/history", async (req, res) => {
  const product = z
    .string()
    .regex(/^[0-9a-f]{24}$/i)
    .safeParse(req.query.product);
  if (req.query.product !== undefined && !product.success) {
    res.status(400).json({ error: "Unknown product." });
    return;
  }
  const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
  const rows = await StockMoveModel.find(product.success ? { productId: product.data } : {})
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * HISTORY_PAGE)
    .limit(HISTORY_PAGE + 1)
    .lean();
  res.json({ items: rows.slice(0, HISTORY_PAGE), hasMore: rows.length > HISTORY_PAGE });
});

export default router;
