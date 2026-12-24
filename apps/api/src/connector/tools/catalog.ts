import { z } from "zod";
import { AiToolError } from "../../ai/errors.js";
import { periodFields, resolvePeriod } from "../../ai/period.js";
import { CategoryModel } from "../../models/Category.js";
import { CouponModel } from "../../models/Coupon.js";
import { ProductModel } from "../../models/Product.js";
import { escapeRegex } from "../../lib/escape-regex.js";
import { optionText } from "../../lib/stock.js";
import { hasVariants, type VariantGroup } from "../../lib/variants.js";
import { connectorTool } from "../types.js";
import { findCategory, findProduct, taka, valuesBefore } from "./shared.js";

/** The shop can only show photos from these places (apps/web/next.config.ts). */
const PHOTO_HOSTS = [
  "res.cloudinary.com",
  "ik.imagekit.io",
  "i.ibb.co",
  "i.ibb.co.com",
  "images.unsplash.com",
];
const photo = z
  .string()
  .url()
  .refine(
    (url) => {
      const { protocol, hostname } = new URL(url);
      return protocol === "https:" && PHOTO_HOSTS.includes(hostname);
    },
    { message: `the shop only shows photos hosted at ${PHOTO_HOSTS.join(", ")}` },
  );

/** The option someone means, or null for a product without options. */
function pickOption(
  product: { title: string; variants?: VariantGroup[] },
  wanted: string | undefined,
) {
  if (!hasVariants(product)) {
    if (wanted) throw new AiToolError(`"${product.title}" has no options.`);
    return null;
  }
  const all = product.variants!.flatMap((group) =>
    (group.options ?? []).map((entry) => ({
      group: String(group.name),
      value: String(entry.value),
      stock: entry.stock ?? 0,
    })),
  );
  const names = all.map((entry) => `${entry.group}: ${entry.value}`).join("; ");
  if (!wanted) throw new AiToolError(`"${product.title}" has options. Say which one: ${names}`);
  const same = (value: string) => value.trim().toLowerCase() === wanted.toLowerCase();
  // A size saved as "M= Chest 38, Length 27" is known to people as "M".
  const matches = all.filter((entry) => same(entry.value) || same(entry.value.split("=")[0]));
  if (matches.length !== 1) {
    throw new AiToolError(`No single option "${wanted}" on "${product.title}". Options: ${names}`);
  }
  const [{ group, value, stock }] = matches;
  return { stock, label: optionText([{ group, value }]), selected: { [group]: value } };
}

const option = z
  .object({
    value: z.string().trim().min(1).max(200).describe('E.g. "M" or "Double battery".'),
    stock: z.number().int().min(0).default(0),
    regularPrice: z
      .number()
      .min(0)
      .optional()
      .describe(
        "Only if this option costs something else. The product's discount in taka comes off this too.",
      ),
    sku: z.string().trim().max(80).optional(),
    image: photo.optional(),
  })
  .strict();
const variants = z
  .array(
    z
      .object({ name: z.string().trim().min(1).max(60), options: z.array(option).min(1).max(40) })
      .strict(),
  )
  .max(4)
  .describe("Choices such as Size or Battery. Each group has a name and options.");

const productFields = {
  title: z.string().trim().min(2).max(200),
  description: z.string().max(20_000).optional(),
  category: z.string().trim().min(1).describe("Category name, slug or id. See listCategories."),
  regularPrice: z.number().min(0).describe("Full price in taka."),
  salePrice: z
    .number()
    .min(0)
    .nullable()
    .optional()
    .describe(
      "Discounted price customers pay, lower than regularPrice. null removes the discount.",
    ),
  buyingPrice: z
    .number()
    .min(0)
    .optional()
    .describe("What the shop paid for one. Profit figures need it."),
  images: z.array(photo).max(20).optional().describe("Photo links, main photo first."),
  sizeChartUrl: photo.optional(),
  freeDelivery: z.boolean().optional(),
  readyStock: z.boolean().optional().describe("On the shelf and can ship today."),
  visible: z.boolean().optional().describe("Shown in the shop."),
  featured: z.boolean().optional(),
  bestSelling: z.boolean().optional(),
  newArrival: z.boolean().optional(),
};

type ProductInput = {
  [K in keyof typeof productFields]?: z.infer<(typeof productFields)[K]>;
};

/** From the plain names Claude sees to the shop's own fields. */
async function toProduct(input: ProductInput) {
  const category = input.category ? await findCategory(input.category) : undefined;
  const fields: Record<string, unknown> = {
    title: input.title,
    description: input.description,
    category: category ? String(category._id) : undefined,
    categorySlug: category?.slug,
    price: input.regularPrice,
    // The shop's odd naming: compareAtPrice is the lower, discounted price.
    compareAtPrice: input.salePrice,
    buyingPrice: input.buyingPrice,
    images: input.images,
    sizeChartUrl: input.sizeChartUrl,
    freeDelivery: input.freeDelivery,
    readyStock: input.readyStock,
    isActive: input.visible,
    isFeatured: input.featured,
    isBestSelling: input.bestSelling,
    isNewArrival: input.newArrival,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

const toVariants = (groups: z.infer<typeof variants>) =>
  groups.map((group) => ({
    name: group.name,
    options: group.options.map(({ regularPrice, ...rest }) => ({
      ...rest,
      ...(regularPrice === undefined ? {} : { price: regularPrice }),
    })),
  }));

function checkPrices(regular: number, sale: number | null | undefined) {
  if (sale != null && sale >= regular) {
    throw new AiToolError(
      `The sale price (${taka(sale)}) must be lower than the regular price (${taka(regular)}).`,
    );
  }
}

const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);

async function freeSlug(title: string, taken: (slug: string) => Promise<unknown>): Promise<string> {
  const base = slugify(title) || "item";
  for (let n = 1; n < 50; n += 1) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!(await taken(slug))) return slug;
  }
  throw new AiToolError("Could not make a free web address for this name. Try another name.");
}

export const catalogTools = [
  connectorTool({
    name: "listProducts",
    title: "All products",
    type: "read",
    description:
      "Products with prices, buying price, stock and whether they are visible. Filter by category, stock or visibility, 50 a page. " +
      "To find one product by name use searchProduct; for everything about one use getProduct.",
    schema: z
      .object({
        category: z.string().trim().optional().describe("Category name, slug or id."),
        stock: z.enum(["all", "out", "low"]).default("all").describe('"low" is 1 to 3 left.'),
        visibility: z.enum(["all", "visible", "hidden"]).default("all"),
        page: z.number().int().min(1).default(1),
      })
      .strict(),
    handler: async ({ category, stock, visibility, page }) => {
      const filter: Record<string, unknown> = {};
      if (category) filter.category = (await findCategory(category))._id;
      if (stock === "out") filter.stock = { $lte: 0 };
      if (stock === "low") filter.stock = { $gt: 0, $lte: 3 };
      if (visibility === "visible") filter.isActive = { $ne: false };
      if (visibility === "hidden") filter.isActive = false;
      const [rows, total] = await Promise.all([
        ProductModel.find(filter)
          .select(
            "title slug categorySlug price compareAtPrice buyingPrice stock readyStock isActive images variants",
          )
          .sort({ title: 1 })
          .skip((page - 1) * 50)
          .limit(50)
          .lean(),
        ProductModel.countDocuments(filter),
      ]);
      return {
        data: {
          total,
          page,
          pages: Math.ceil(total / 50),
          products: rows.map((p) => ({
            id: String(p._id),
            title: p.title,
            category: p.categorySlug,
            regularPrice: p.price,
            salePrice: p.compareAtPrice > 0 && p.compareAtPrice < p.price ? p.compareAtPrice : null,
            buyingPrice: p.buyingPrice || null,
            stock: p.stock,
            readyStock: p.readyStock === true,
            visible: p.isActive !== false,
            photos: p.images?.length ?? 0,
            options: (p.variants ?? []).map(
              (g: { name: string; options: Array<{ value: string; stock?: number }> }) => ({
                name: g.name,
                options: g.options.map((o) => ({ value: o.value, stock: o.stock ?? 0 })),
              }),
            ),
          })),
        },
      };
    },
  }),

  connectorTool({
    name: "getStockValue",
    title: "What the stock is worth",
    type: "read",
    description:
      "What the stock on hand is worth at buying price and at selling price, how many products are out or low, how many units are " +
      "ordered beyond the stock (soldBeyondStock), and which " +
      "in-stock products have no buying price (they count as ৳0, so the cost figure is too low until those are filled in).",
    schema: z.object({}).strict(),
    handler: async () => {
      const rows = await ProductModel.find()
        .select("title price compareAtPrice buyingPrice stock")
        .lean();
      const held = rows.filter((p) => (p.stock ?? 0) > 0);
      const total = (pick: (p: (typeof rows)[number]) => number) =>
        held.reduce((sum, p) => sum + pick(p) * p.stock, 0);
      const missing = held.filter((p) => !p.buyingPrice);
      return {
        data: {
          currency: "BDT",
          products: rows.length,
          units: held.reduce((sum, p) => sum + p.stock, 0),
          atBuyingPrice: total((p) => p.buyingPrice ?? 0),
          atSellingPrice: total((p) =>
            p.compareAtPrice > 0 && p.compareAtPrice < p.price ? p.compareAtPrice : p.price,
          ),
          outOfStock: rows.filter((p) => (p.stock ?? 0) <= 0).length,
          soldBeyondStock: rows.reduce((sum, p) => sum + Math.max(0, -(p.stock ?? 0)), 0),
          low: held.filter((p) => p.stock <= 3).length,
          inStockWithoutBuyingPrice: missing.slice(0, 50).map((p) => p.title),
        },
      };
    },
  }),

  connectorTool({
    name: "createProduct",
    title: "Add a product",
    type: "change",
    description:
      "Add a new product. Without photos it is added hidden, because the shop would show an empty picture; photos can be added " +
      "in the admin, or as links. Confirm the title, category, prices and stock with the admin before adding.",
    schema: z
      .object({
        ...productFields,
        stock: z
          .number()
          .int()
          .min(0)
          .default(0)
          .describe("Ignored when there are variants: each option has its own."),
        variants: variants.optional(),
      })
      .strict(),
    handler: async ({ stock, variants: groups, ...input }, ctx) => {
      checkPrices(input.regularPrice, input.salePrice);
      const title = escapeRegex(input.title);
      if (await ProductModel.exists({ title: { $regex: `^${title}$`, $options: "i" } })) {
        throw new AiToolError(
          `There is already a product called "${input.title}". Change it with updateProduct, or use another title.`,
        );
      }
      const fields = await toProduct(input);
      const { item } = await ctx.api<{
        item: { _id: string; slug: string; isActive: boolean; stock: number };
      }>("POST", "/api/products", {
        body: {
          ...fields,
          slug: await freeSlug(input.title, (slug) => ProductModel.exists({ slug })),
          stock,
          variants: groups ? toVariants(groups) : [],
          isActive: input.images?.length ? (input.visible ?? true) : false,
        },
      });
      return {
        data: {
          id: item._id,
          title: input.title,
          visible: item.isActive,
          stock: item.stock,
          adminPage: `/admin/products/${item._id}`,
          ...(input.images?.length ? {} : { note: "Added hidden: it has no photos yet." }),
        },
        summary: `Added product "${input.title}" at ${taka(input.salePrice ?? input.regularPrice)}`,
      };
    },
  }),

  connectorTool({
    name: "updateProduct",
    title: "Change a product",
    type: "change",
    description:
      "Change a product's details, prices, photos or visibility. Send only what changes. Use setStock for stock. " +
      "images replaces every photo and variants replaces every option, so read the product with getProduct first and send the " +
      "full list. To take a product off the shop, set visible to false; products cannot be deleted from here.",
    schema: z
      .object({
        product: z.string().trim().min(1).describe("Product id, slug or exact title."),
        ...z.object(productFields).partial().shape,
        variants: variants.optional(),
      })
      .strict(),
    handler: async ({ product: given, variants: groups, ...input }, ctx) => {
      const product = await findProduct(given);
      const changes: Record<string, unknown> = await toProduct(input);
      if (groups) changes.variants = toVariants(groups);
      if (Object.keys(changes).length === 0) throw new AiToolError("Nothing to change was given.");
      if (input.regularPrice !== undefined || input.salePrice != null) {
        const sale = input.salePrice === undefined ? product.compareAtPrice : input.salePrice;
        checkPrices(input.regularPrice ?? product.price, sale && sale > 0 ? sale : null);
      }
      if (changes.isActive === true) {
        const photos = (input.images ?? product.images) as string[] | undefined;
        if (!photos?.length)
          throw new AiToolError("Add at least one photo before showing this product.");
      }
      const before = valuesBefore(product, changes);
      await ctx.api("PATCH", `/api/products/${product._id}`, {
        // An emptied options list falls back to the stock sent with it.
        body: groups?.length === 0 ? { ...changes, stock: product.stock ?? 0 } : changes,
      });
      return {
        data: {
          id: String(product._id),
          title: input.title ?? product.title,
          changed: changes,
          before,
        },
        summary: `Changed ${Object.keys(input)
          .concat(groups ? "options" : [])
          .join(", ")} of "${product.title}"`,
        before,
      };
    },
  }),

  connectorTool({
    name: "setStock",
    title: "Set or adjust stock",
    type: "change",
    description:
      "Set a product's stock to a number, or change it by an amount (+10 arrived, -2 missing). Give setTo or changeBy, not both. " +
      "Stock below zero means more was ordered than was on hand. A product with options needs the option, such as M. For broken units use recordDamagedStock, which also counts the loss.",
    schema: z
      .object({
        product: z.string().trim().min(1).describe("Product id, slug or exact title."),
        option: z
          .string()
          .trim()
          .optional()
          .describe('The option\'s value, e.g. "M". Needed when the product has options.'),
        setTo: z.number().int().min(0).max(100_000).optional(),
        changeBy: z.number().int().min(-100_000).max(100_000).optional(),
      })
      .strict(),
    handler: async ({ product: given, option: wanted, setTo, changeBy }, ctx) => {
      if ((setTo === undefined) === (changeBy === undefined)) {
        throw new AiToolError("Give either setTo or changeBy.");
      }
      const product = await findProduct(given);
      const chosen = pickOption(product, wanted);
      const was = chosen?.stock ?? product.stock ?? 0;
      const change = setTo === undefined ? changeBy! : setTo - was;
      // The shop sells past zero, so stock can start below it. Adding is always fine.
      if (change < 0 && was + change < 0) {
        throw new AiToolError(`Only ${was} in stock, so it cannot go down by ${-change}.`);
      }
      const { item } = await ctx.api<{ item: { stock: number } }>(
        "POST",
        "/api/admin/stock/adjust",
        {
          body: { productId: String(product._id), selected: chosen?.selected ?? {}, change },
        },
      );
      return {
        data: { product: product.title, was, now: was + change, totalStock: item.stock },
        summary: `Stock of "${product.title}"${chosen ? ` (${chosen.label})` : ""}: ${was} to ${was + change}`,
        before: { stock: was },
      };
    },
  }),

  connectorTool({
    name: "recordDamagedStock",
    title: "Write off damaged stock",
    type: "change",
    description:
      "Write off broken units: takes them out of stock and records the loss at buying price, which the accounts subtract. " +
      "This cannot be undone from here.",
    schema: z
      .object({
        product: z.string().trim().min(1).describe("Product id, slug or exact title."),
        option: z
          .string()
          .trim()
          .optional()
          .describe('The option\'s value, e.g. "M". Needed when the product has options.'),
        quantity: z.number().int().min(1).max(10_000),
        reason: z.string().trim().max(200).optional(),
      })
      .strict(),
    handler: async ({ product: given, option: wanted, quantity, reason }, ctx) => {
      const product = await findProduct(given);
      const chosen = pickOption(product, wanted);
      const result = await ctx.api<{ item: { stock: number }; damaged: { totalCost: number } }>(
        "POST",
        `/api/admin/products/${product._id}/damage`,
        { body: { quantity, reason, selected: chosen?.selected ?? {} } },
      );
      return {
        data: {
          product: product.title,
          totalStock: result.item.stock,
          loss: result.damaged.totalCost,
        },
        summary: `Wrote off ${quantity} x "${product.title}"${chosen ? ` (${chosen.label})` : ""} (${taka(result.damaged.totalCost)})`,
        before: { stock: chosen?.stock ?? product.stock ?? 0 },
      };
    },
  }),

  connectorTool({
    name: "listDamagedStock",
    title: "Damaged stock",
    type: "read",
    description:
      "Units written off as damaged in a period, with the reason and what they cost the shop.",
    schema: z.object(periodFields),
    handler: async (input, ctx) => {
      const { from, to } = resolvePeriod(input);
      return {
        data: await ctx.api("GET", "/api/admin/damaged", { query: { from, to, limit: 100 } }),
      };
    },
  }),

  connectorTool({
    name: "listCategories",
    title: "Categories",
    type: "read",
    description: "Every category with its id, parent, number of products and whether it is shown.",
    schema: z.object({}).strict(),
    handler: async () => {
      const [categories, counts] = await Promise.all([
        CategoryModel.find().sort({ order: 1, name: 1 }).lean(),
        ProductModel.aggregate<{ _id: unknown; count: number }>([
          { $group: { _id: "$category", count: { $sum: 1 } } },
        ]),
      ]);
      const countOf = new Map(counts.map((row) => [String(row._id), row.count]));
      const nameOf = new Map(categories.map((c) => [String(c._id), c.name]));
      return {
        data: {
          categories: categories.map((c) => ({
            id: String(c._id),
            name: c.name,
            slug: c.slug,
            description: c.description,
            parent: c.parentId ? (nameOf.get(String(c.parentId)) ?? null) : null,
            products: countOf.get(String(c._id)) ?? 0,
            order: c.order,
            visible: c.active !== false,
            featured: c.featured === true,
          })),
        },
      };
    },
  }),

  connectorTool({
    name: "createCategory",
    title: "Add a category",
    type: "change",
    description:
      "Add a category, optionally inside another one. Its icon can be chosen on the admin's Categories page.",
    schema: z
      .object({
        name: z.string().trim().min(2).max(80),
        description: z.string().trim().max(500).optional(),
        parent: z.string().trim().optional().describe("Parent category name, slug or id."),
        image: photo.optional(),
        order: z.number().int().min(0).optional().describe("Lower comes first."),
        featured: z.boolean().optional(),
      })
      .strict(),
    handler: async ({ parent, ...input }, ctx) => {
      if (
        await CategoryModel.exists({
          name: { $regex: `^${escapeRegex(input.name)}$`, $options: "i" },
        })
      ) {
        throw new AiToolError(`There is already a category called "${input.name}".`);
      }
      const { item } = await ctx.api<{ item: { _id: string; slug: string } }>(
        "POST",
        "/api/categories",
        {
          body: {
            ...input,
            slug: await freeSlug(input.name, (slug) => CategoryModel.exists({ slug })),
            parentId: parent ? String((await findCategory(parent))._id) : null,
          },
        },
      );
      return {
        data: { id: item._id, name: input.name, slug: item.slug },
        summary: `Added category "${input.name}"`,
      };
    },
  }),

  connectorTool({
    name: "updateCategory",
    title: "Change a category",
    type: "change",
    description:
      "Rename, describe, move, reorder, show or hide a category. Send only what changes. Categories cannot be deleted from here; " +
      "set visible to false instead.",
    schema: z
      .object({
        category: z.string().trim().min(1).describe("Category name, slug or id."),
        name: z.string().trim().min(2).max(80).optional(),
        description: z.string().trim().max(500).optional(),
        parent: z
          .string()
          .trim()
          .nullable()
          .optional()
          .describe("Parent name, slug or id. null moves it to the top level."),
        image: photo.optional(),
        order: z.number().int().min(0).optional(),
        featured: z.boolean().optional(),
        visible: z.boolean().optional(),
      })
      .strict(),
    handler: async ({ category: given, ...input }, ctx) => {
      const { parent, visible, ...rest } = input;
      const category = await findCategory(given);
      const changes: Record<string, unknown> = {
        ...rest,
        ...(visible === undefined ? {} : { active: visible }),
        ...(parent === undefined
          ? {}
          : { parentId: parent === null ? null : String((await findCategory(parent))._id) }),
      };
      if (Object.keys(changes).length === 0) throw new AiToolError("Nothing to change was given.");
      const before = valuesBefore(category, changes);
      await ctx.api("PATCH", `/api/categories/${category._id}`, { body: changes });
      return {
        data: { id: String(category._id), changed: changes, before },
        summary: `Changed ${Object.keys(input).join(", ")} of category "${category.name}"`,
        before,
      };
    },
  }),

  connectorTool({
    name: "listCoupons",
    title: "Coupons",
    type: "read",
    description:
      "Every coupon code with its discount, limits, dates, how often it was used and whether it is on.",
    schema: z.object({}).strict(),
    handler: async (_input, ctx) => ({ data: await ctx.api("GET", "/api/admin/coupons") }),
  }),

  connectorTool({
    name: "saveCoupon",
    title: "Add or change a coupon",
    type: "change",
    description:
      "Add a coupon, or change the one that already has this code. A new one needs type and value. Set active to false to switch it off.",
    schema: z
      .object({
        code: z
          .string()
          .trim()
          .min(2)
          .max(40)
          .transform((code) => code.toUpperCase()),
        type: z
          .enum(["fixed", "percent"])
          .optional()
          .describe('"fixed" is taka off, "percent" is a share.'),
        value: z.number().min(0).optional(),
        minOrder: z.number().min(0).optional(),
        maxRedemptions: z.number().int().min(0).optional().describe("0 means no limit."),
        startsAt: z.string().date().optional(),
        endsAt: z.string().date().optional(),
        active: z.boolean().optional(),
      })
      .strict(),
    handler: async ({ code, ...changes }, ctx) => {
      const existing = await CouponModel.findOne({ code }).lean();
      const type = changes.type ?? existing?.type;
      const value = changes.value ?? existing?.value;
      if (!type || value === undefined) throw new AiToolError("A new coupon needs type and value.");
      if (type === "percent" && value > 100)
        throw new AiToolError("A percent coupon cannot be more than 100.");
      if (existing && Object.keys(changes).length === 0)
        throw new AiToolError("Nothing to change was given.");
      const { item } = existing
        ? await ctx.api<{ item: unknown }>("PATCH", `/api/admin/coupons/${existing._id}`, {
            body: changes,
          })
        : await ctx.api<{ item: unknown }>("POST", "/api/admin/coupons", {
            body: { code, ...changes },
          });
      return {
        data: { coupon: item },
        summary: `${existing ? "Changed" : "Added"} coupon ${code}`,
        ...(existing ? { before: valuesBefore(existing, changes) } : {}),
      };
    },
  }),
];
