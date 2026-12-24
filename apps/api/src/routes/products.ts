import { Router } from "express";
import { isValidObjectId, type SortOrder } from "mongoose";
import { z } from "zod";
import { ProductModel } from "../models/Product.js";
import { CategoryModel } from "../models/Category.js";
import { adminRequired } from "../lib/auth.js";
import { setPrivateNoStore } from "../lib/http.js";
import { recordEditedStock } from "../lib/stock.js";
import { hasVariants, variantStock, type VariantGroup } from "../lib/variants.js";

const router = Router();
const PUBLIC_PRODUCT_FIELDS =
  "slug title description category categorySlug price compareAtPrice freeDelivery sizeChartUrl images variants isFeatured isBestSelling isNewArrival featured createdAt updatedAt";
const ADMIN_PRODUCT_FIELDS =
  "slug title description category categorySlug price compareAtPrice freeDelivery cost buyingPrice stock readyStock sizeChartUrl images variants addOns isActive isFeatured isBestSelling isNewArrival featured createdAt updatedAt";

/**
 * Only products that are live on the storefront. Unset means active: the flag
 * was added after the catalogue existed, so absence must not hide a product.
 */
const ACTIVE_ONLY = { isActive: { $ne: false } } as const;

/**
 * Sorts the admin product list offers. `isFeatured: -1` leads the default so
 * the admin list keeps matching the order the storefront shows.
 */
const PRODUCT_SORTS: Record<string, Record<string, SortOrder>> = {
  newest: { isFeatured: -1, createdAt: -1 },
  oldest: { createdAt: 1 },
  title_asc: { title: 1 },
  title_desc: { title: -1 },
  price_asc: { price: 1, createdAt: -1 },
  price_desc: { price: -1, createdAt: -1 },
  stock_asc: { stock: 1, createdAt: -1 },
  stock_desc: { stock: -1, createdAt: -1 },
};

/**
 * Sorts a shopper may ask for. The default keeps featured products first;
 * prices sort by what is actually paid, so see PRICE_DIRECTION instead.
 */
const PUBLIC_SORTS: Record<string, Record<string, SortOrder>> = {
  latest: { createdAt: -1 },
};
const PRICE_DIRECTION: Record<string, 1 | -1> = { price_asc: 1, price_desc: -1 };

/** Aggregation twin of getEffectivePrice: is the discount price in force? */
const IS_DISCOUNTED = {
  $and: [{ $gt: ["$compareAtPrice", 0] }, { $lt: ["$compareAtPrice", "$price"] }],
};

function stripPublicStock<
  T extends { variants?: VariantGroup[]; stock?: number; readyStock?: boolean },
>(product: T) {
  const { stock: _stock, readyStock: _readyStock, variants, ...rest } = product;
  void _stock;
  void _readyStock;
  return {
    ...rest,
    variants: Array.isArray(variants)
      ? variants.map((group) => ({
          name: group.name,
          options: (group.options ?? []).map((option) => {
            const { stock: _optionStock, ...publicOption } = option;
            void _optionStock;
            return publicOption;
          }),
        }))
      : variants,
  };
}

function normalizeVariants(input: unknown): VariantGroup[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((group) => {
      const raw = group as VariantGroup;
      const name = String(raw.name ?? "").trim();
      const seen = new Set<string>();
      const options = (raw.options ?? [])
        .map((option) => ({
          value: String(option.value ?? "").trim(),
          stock: Number(option.stock) || 0,
          sku: option.sku ? String(option.sku).trim() : undefined,
          price:
            option.price !== undefined && option.price !== null && Number(option.price) >= 0
              ? Number(option.price)
              : undefined,
          image: option.image ? String(option.image).trim() || undefined : undefined,
        }))
        .filter((option) => {
          const key = option.value.toLowerCase();
          if (!option.value || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      return { name, options };
    })
    .filter((group) => group.name && group.options.length);
}

function withComputedStock<T extends { variants?: VariantGroup[]; stock?: number }>(product: T) {
  if (!hasVariants(product)) return product;
  return { ...product, stock: variantStock(product.variants) };
}

/**
 * The edit page saves the whole product, stock included, and orders may have
 * come in since it was opened. `stockSeen` is what the page showed, so only the
 * difference typed there is applied to what is left now.
 */
const stockSeenSchema = z.object({
  stock: z.number(),
  /** By "Size|M". */
  options: z.record(z.string(), z.number()),
});

function keepOrdersSince(
  variants: VariantGroup[],
  stock: number,
  current: { stock?: number; variants?: VariantGroup[] },
  body: unknown,
) {
  const seen = stockSeenSchema.safeParse(body);
  if (!seen.success) return { variants, stock };
  const left = new Map<string, number>(
    (current.variants ?? []).flatMap((group) =>
      (group.options ?? []).map(
        (option) => [`${group.name}|${option.value}`, option.stock ?? 0] as const,
      ),
    ),
  );
  return {
    variants: variants.map((group) => ({
      ...group,
      options: group.options?.map((option) => {
        const key = `${group.name}|${option.value}`;
        const was = seen.data.options[key];
        const now = left.get(key);
        if (was === undefined || now === undefined) return option;
        return { ...option, stock: now + (option.stock ?? 0) - was };
      }),
    })),
    stock: hasVariants(current) ? stock : (current.stock ?? 0) + stock - seen.data.stock,
  };
}

/**
 * A slug that works as one part of a web address. "/", "?", "#", "%" and "\\"
 * would cut it short or split it, and the product page would be a 404: this
 * happened to a "1/18 Scale" car, whose slug is made from the title.
 */
function safeSlug(slug: unknown): { slug?: string } {
  if (typeof slug !== "string") return {};
  return { slug: slug.trim().replace(/[/\\?#%]+/g, "-") };
}

async function listProducts(reqQuery: Record<string, string>, options: { includeStock: boolean }) {
  const {
    category,
    q,
    featured,
    isFeatured,
    bestSelling,
    isBestSelling,
    newArrival,
    isNewArrival,
    onSale,
    freeDelivery,
    stock,
    active,
    sort: sortKey,
    page = "1",
    limit = "20",
  } = reqQuery;
  const filter: Record<string, unknown> = {};
  const andConditions: Record<string, unknown>[] = [];

  // The storefront never gets a say: a deactivated product is invisible there
  // whatever the query asks for. The admin list may ask for either side.
  if (!options.includeStock) {
    Object.assign(filter, ACTIVE_ONLY);
  } else if (active === "active") {
    Object.assign(filter, ACTIVE_ONLY);
  } else if (active === "inactive") {
    filter.isActive = false;
  }

  if (category && category !== "all") {
    // Shop links carry the slug; the product page and admin send the id.
    const categoryDoc = await CategoryModel.findOne(
      /^[0-9a-f]{24}$/i.test(category)
        ? { $or: [{ slug: category }, { _id: category }] }
        : { slug: category },
    )
      .select("_id")
      .lean();
    if (categoryDoc) {
      const activeCategories = await CategoryModel.find({ active: true })
        .select("_id parentId")
        .lean();
      const childMap = new Map<string, string[]>();
      activeCategories.forEach((cat) => {
        if (!cat.parentId) return;
        const key = String(cat.parentId);
        childMap.set(key, [...(childMap.get(key) || []), String(cat._id)]);
      });
      const ids = new Set<string>([String(categoryDoc._id)]);
      const stack = [...(childMap.get(String(categoryDoc._id)) || [])];
      while (stack.length > 0) {
        const id = stack.pop();
        if (!id || ids.has(id)) continue;
        ids.add(id);
        stack.push(...(childMap.get(id) || []));
      }
      filter.category = { $in: Array.from(ids) };
    } else {
      // No such category document. Older products may still carry the slug.
      filter.categorySlug = category;
    }
  }

  if (featured === "true" || isFeatured === "true") {
    andConditions.push({ $or: [{ isFeatured: true }, { featured: true }] });
  }
  if (bestSelling === "true" || isBestSelling === "true") {
    filter.isBestSelling = true;
  }
  if (newArrival === "true" || isNewArrival === "true") {
    filter.isNewArrival = true;
  }
  if (onSale === "true") filter.$expr = IS_DISCOUNTED;
  if (freeDelivery === "true") filter.freeDelivery = true;
  if (options.includeStock && stock === "low") filter.stock = { $gt: 0, $lte: 3 };
  if (options.includeStock && stock === "out") filter.stock = { $lte: 0 };
  if (q) filter.$text = { $search: q };
  if (andConditions.length) filter.$and = andConditions;

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.max(1, Math.min(Number(limit) || 20, 100));
  const skip = (pageNum - 1) * limitNum;
  const sorts = options.includeStock ? PRODUCT_SORTS : PUBLIC_SORTS;
  const chosenSort = (sortKey && sorts[sortKey]) || PRODUCT_SORTS.newest;
  const priceDirection = options.includeStock ? undefined : PRICE_DIRECTION[sortKey ?? ""];
  // A text search is ranked by relevance first; the chosen sort then breaks ties.
  const sort: Record<string, SortOrder | { $meta: "textScore" }> = q
    ? { score: { $meta: "textScore" }, ...chosenSort }
    : chosenSort;
  const fields = options.includeStock ? ADMIN_PRODUCT_FIELDS : PUBLIC_PRODUCT_FIELDS;

  const [rawItems, total] = await Promise.all([
    priceDirection
      ? ProductModel.aggregate<
          Record<string, unknown> & { variants?: VariantGroup[]; stock?: number }
        >([
          // Unlike find(), aggregate() does not cast ids in the filter.
          {
            $match: ProductModel.find().cast(ProductModel, { ...filter }) as Record<
              string,
              unknown
            >,
          },
          { $addFields: { paidPrice: { $cond: [IS_DISCOUNTED, "$compareAtPrice", "$price"] } } },
          { $sort: { paidPrice: priceDirection, createdAt: -1, _id: 1 } },
          { $skip: skip },
          { $limit: limitNum },
          { $project: Object.fromEntries(fields.split(" ").map((field) => [field, 1])) },
        ])
      : ProductModel.find(filter).sort(sort).skip(skip).limit(limitNum).select(fields).lean(),
    ProductModel.countDocuments(filter),
  ]);
  const items = rawItems
    .map(withComputedStock)
    .map((item) => (options.includeStock ? item : stripPublicStock(item)));
  const totalPages = Math.ceil(total / limitNum);

  return {
    items,
    total,
    page: pageNum,
    limit: limitNum,
    totalPages,
    hasMore: pageNum < totalPages,
  };
}

router.get("/", async (req, res) => {
  setPrivateNoStore(res);
  res.json(await listProducts(req.query as Record<string, string>, { includeStock: false }));
});

router.get("/admin/all", adminRequired, async (req, res) => {
  setPrivateNoStore(res);
  res.json(await listProducts(req.query as Record<string, string>, { includeStock: true }));
});

// One product for the admin editor page: by id, hidden products included, with
// stock and buying price, in the same shape as an /admin/all row.
router.get("/admin/item/:id", adminRequired, async (req, res) => {
  setPrivateNoStore(res);
  const item = isValidObjectId(req.params.id)
    ? await ProductModel.findById(req.params.id).select(ADMIN_PRODUCT_FIELDS).lean()
    : null;
  if (!item) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ item: withComputedStock(item) });
});

const MAX_ADD_ONS = 6;

/**
 * What to offer alongside the given products: each one's own add-ons, or its
 * category's (then the parent category's) when it has none. Leaves out the
 * products themselves and anything hidden from the shop.
 */
async function findAddOnIds(productIds: string[]): Promise<string[]> {
  const products = await ProductModel.find({ _id: { $in: productIds } })
    .select("addOns category")
    .lean<Array<{ _id: unknown; addOns?: unknown[]; category?: unknown }>>();
  const byId = new Map(products.map((product) => [String(product._id), product]));

  const needCategories = products.some((product) => !product.addOns?.length);
  const categories = needCategories
    ? await CategoryModel.find({})
        .select("addOns parentId")
        .lean<Array<{ _id: unknown; addOns?: unknown[]; parentId?: unknown }>>()
    : [];
  const categoryById = new Map(categories.map((category) => [String(category._id), category]));

  const found = new Set<string>();
  for (const id of productIds) {
    const product = byId.get(id);
    if (!product) continue;
    let addOns = product.addOns ?? [];
    let category = categoryById.get(String(product.category));
    // The hop limit guards against a category loop in old data.
    for (let hops = 0; !addOns.length && category && hops < 5; hops++) {
      addOns = category.addOns ?? [];
      category = categoryById.get(String(category.parentId));
    }
    addOns.forEach((addOn) => found.add(String(addOn)));
  }
  productIds.forEach((id) => found.delete(id));
  return [...found];
}

router.get("/add-ons", async (req, res) => {
  setPrivateNoStore(res);
  const ids = String(req.query.ids ?? "")
    .split(",")
    .filter((id) => /^[0-9a-f]{24}$/i.test(id))
    .slice(0, 50);
  const addOnIds = await findAddOnIds(ids);
  const items = await ProductModel.find({ _id: { $in: addOnIds }, ...ACTIVE_ONLY })
    .select(PUBLIC_PRODUCT_FIELDS)
    .lean();
  // Keep the order the admin put them in.
  items.sort((a, b) => addOnIds.indexOf(String(a._id)) - addOnIds.indexOf(String(b._id)));
  res.json({ items: items.slice(0, MAX_ADD_ONS).map((item) => stripPublicStock(item)) });
});

router.get("/:slug", async (req, res) => {
  // A deactivated product is a 404 on the storefront, not a hidden-but-reachable
  // page — otherwise a shared link would still sell it.
  const item = await ProductModel.findOne({ slug: req.params.slug, ...ACTIVE_ONLY })
    .select(PUBLIC_PRODUCT_FIELDS)
    .lean();
  if (!item) {
    res.status(404).json({ error: "not found" });
    return;
  }
  setPrivateNoStore(res);
  res.json({ item: stripPublicStock(withComputedStock(item)) });
});

router.post("/", adminRequired, async (req, res) => {
  try {
    const variants = normalizeVariants(req.body.variants);
    const created = await ProductModel.create({
      ...req.body,
      ...safeSlug(req.body.slug),
      variants,
      stock: variants.length ? variantStock(variants) : Number(req.body.stock) || 0,
      featured: req.body.isFeatured ?? req.body.featured ?? false,
      isFeatured: req.body.isFeatured ?? req.body.featured ?? false,
    });
    await recordEditedStock(null, created.toObject(), req.user?.email);
    res.status(201).json({ item: created });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

router.patch("/:id", adminRequired, async (req, res) => {
  try {
    const { stockSeen, ...body } = req.body;
    const current = await ProductModel.findById(req.params.id)
      .select("title stock variants")
      .lean();
    if (!current) {
      res.status(404).json({ error: "not found" });
      return;
    }
    const sent = body.variants !== undefined ? normalizeVariants(body.variants) : undefined;
    const kept = sent && keepOrdersSince(sent, Number(body.stock) || 0, current, stockSeen);
    const variants = kept?.variants;
    const update = {
      ...body,
      ...safeSlug(req.body.slug),
      ...(variants !== undefined
        ? {
            variants,
            stock: variants.length ? variantStock(variants) : kept?.stock,
          }
        : {}),
      ...(req.body.isFeatured !== undefined || req.body.featured !== undefined
        ? {
            featured: req.body.isFeatured ?? req.body.featured,
            isFeatured: req.body.isFeatured ?? req.body.featured,
          }
        : {}),
    };
    const updated = await ProductModel.findByIdAndUpdate(req.params.id, update, {
      new: true,
    }).lean();
    if (!updated) {
      res.status(404).json({ error: "not found" });
      return;
    }
    if (variants !== undefined || body.stock !== undefined) {
      await recordEditedStock(current, updated, req.user?.email);
    }
    res.json({ item: updated });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

router.delete("/:id", adminRequired, async (req, res) => {
  await ProductModel.findByIdAndDelete(req.params.id);
  res.status(204).end();
});

export default router;
