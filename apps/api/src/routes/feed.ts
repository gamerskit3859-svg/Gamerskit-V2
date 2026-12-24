import { Router } from "express";
import { CategoryModel } from "../models/Category.js";
import { ProductModel } from "../models/Product.js";
import { getEffectivePrice } from "../lib/pricing.js";

const router = Router();
const BRAND = "GK Shop"; // same name the product pages give Meta and Google
// Google takes at most 10 extra photos per product, Meta 50.
const MAX_EXTRA_IMAGES = 10;
const DEFAULT_SITE_URL =
  process.env.SITE_URL ||
  process.env.FRONTEND_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://gamerskitbd.com";

type FeedCategory = {
  _id: unknown;
  slug?: string;
  name?: string;
};

type FeedProduct = {
  _id: unknown;
  slug: string;
  title: string;
  description?: string;
  category?: unknown;
  categorySlug?: string;
  price: number;
  compareAtPrice?: number;
  images?: string[];
};

// Ids from Google's product taxonomy, which Meta reads too:
// https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt
// Tested in order against "<category name> <title>", so the narrow ones come
// first: a "Drift Track Mouse Pad" is not a car, and neither is a mask with a
// remote.
const CATEGORY_IDS: Array<{ pattern: RegExp; id: string }> = [
  { pattern: /mouse ?pad/i, id: "1993" }, // Computer Accessories > Mouse Pads
  { pattern: /costume|\bmasks?\b/i, id: "5194" }, // Costumes & Accessories > Masks
  { pattern: /\bsleeves?\b/i, id: "5942" }, // Arm Warmers & Sleeves
  { pattern: /\bboats?\b/i, id: "3532" }, // Remote Control Boats & Watercraft
  { pattern: /\brc\b|remote control|\bdrift\b/i, id: "3601" }, // Remote Control Cars & Trucks
  { pattern: /yo-?yo/i, id: "3929" }, // Yo-Yos
  { pattern: /spinner|fidget|\bgyro\b/i, id: "3074" }, // Executive Toys
  { pattern: /\bf1\b|formula|jersey|t-?shirt|e-?sports?/i, id: "5322" }, // Clothing > Activewear
  { pattern: /headphone|earbud|headset/i, id: "505771" }, // Headphones & Headsets
  { pattern: /console|playstation|xbox|nintendo/i, id: "1294" }, // Video Game Consoles
];

function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function stripHtml(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function categoryText(product: FeedProduct, categories: Map<string, FeedCategory>): string {
  const byId = product.category ? categories.get(String(product.category)) : undefined;
  return byId?.name || byId?.slug || product.categorySlug || "";
}

/** Empty when nothing fits: no category is better than a wrong one. */
function googleCategoryId(text: string): string {
  return CATEGORY_IDS.find((entry) => entry.pattern.test(text))?.id ?? "";
}

function bdt(amount: number): string {
  return `${Number(amount).toFixed(0)} BDT`;
}

function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${DEFAULT_SITE_URL.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

// Stock is deliberately not looked at: the shop takes orders for products whose
// stock shows 0, so they are advertised as available like every other product.
function feedRows(products: FeedProduct[], categories: Map<string, FeedCategory>) {
  return products
    .filter((product) => product.slug && product.title && product.price > 0)
    .filter((product) => Boolean(product.images?.some(Boolean)))
    .map((product) => {
      const category = categoryText(product, categories);
      const description =
        stripHtml(product.description || product.title).slice(0, 5000) || product.title;
      const effectivePrice = getEffectivePrice(product);
      const [image, ...extraImages] = (product.images ?? []).filter(Boolean);
      return {
        id: String(product._id),
        title: product.title,
        description,
        link: absoluteUrl(`/product/${encodeURIComponent(product.slug)}`),
        imageLink: absoluteUrl(image),
        additionalImageLinks: extraImages.slice(0, MAX_EXTRA_IMAGES).map(absoluteUrl),
        // Regular price plus sale price, so an ad can show the discount.
        price: bdt(product.price),
        salePrice: effectivePrice < product.price ? bdt(effectivePrice) : "",
        availability: "in stock",
        condition: "new",
        brand: BRAND,
        googleProductCategory: googleCategoryId(`${category} ${product.title}`),
        identifierExists: "false",
      };
    });
}

/** A tag on its own line, or nothing at all when there is no value. */
function optionalTag(name: string, value: string): string {
  return value ? `\n      <g:${name}>${escapeXml(value)}</g:${name}>` : "";
}

function metaXml(rows: ReturnType<typeof feedRows>): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${escapeXml(BRAND)} Product Feed</title>
    <link>${escapeXml(DEFAULT_SITE_URL)}</link>
    <description>${escapeXml(BRAND)} catalog feed</description>
${rows
  .map(
    (row) => `    <item>
      <g:id>${escapeXml(row.id)}</g:id>
      <g:title>${escapeXml(row.title)}</g:title>
      <g:description>${escapeXml(row.description)}</g:description>
      <g:link>${escapeXml(row.link)}</g:link>
      <g:image_link>${escapeXml(row.imageLink)}</g:image_link>${row.additionalImageLinks
        .map((link) => optionalTag("additional_image_link", link))
        .join("")}
      <g:price>${escapeXml(row.price)}</g:price>${optionalTag("sale_price", row.salePrice)}
      <g:availability>${row.availability}</g:availability>
      <g:condition>${row.condition}</g:condition>
      <g:brand>${escapeXml(row.brand)}</g:brand>${optionalTag("google_product_category", row.googleProductCategory)}
      <g:identifier_exists>${row.identifierExists}</g:identifier_exists>
    </item>`,
  )
  .join("\n")}
  </channel>
</rss>`;
}

function googleTsv(rows: ReturnType<typeof feedRows>): string {
  const headers = [
    "id",
    "title",
    "description",
    "link",
    "image_link",
    "additional_image_link",
    "price",
    "sale_price",
    "availability",
    "condition",
    "brand",
    "google_product_category",
    "identifier_exists",
  ];
  const clean = (value: unknown) =>
    String(value ?? "")
      .replace(/\t|\r|\n/g, " ")
      .trim();
  return [
    headers.join("\t"),
    ...rows.map((row) =>
      [
        row.id,
        row.title,
        row.description,
        row.link,
        row.imageLink,
        // Comma-separated, so a comma inside a URL has to be escaped.
        row.additionalImageLinks.map((link) => link.replace(/,/g, "%2C")).join(","),
        row.price,
        row.salePrice,
        row.availability,
        row.condition,
        row.brand,
        row.googleProductCategory,
        row.identifierExists,
      ]
        .map(clean)
        .join("\t"),
    ),
  ].join("\n");
}

router.get("/", async (req, res) => {
  const format = String(req.query.format || "meta").toLowerCase();
  const [products, categories] = await Promise.all([
    // The feed is a storefront surface, so a deactivated product must drop out
    // of it too — otherwise Meta and Google keep advertising an unbuyable page.
    ProductModel.find({ isActive: { $ne: false } })
      .select("slug title description category categorySlug price compareAtPrice images")
      .sort({ updatedAt: -1 })
      .lean<FeedProduct[]>(),
    CategoryModel.find({ active: true }).select("slug name").lean<FeedCategory[]>(),
  ]);
  const categoryMap = new Map(categories.map((category) => [String(category._id), category]));
  const rows = feedRows(products, categoryMap);

  res.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=3600");

  if (format === "google") {
    res.type("text/tab-separated-values; charset=utf-8");
    res.send(googleTsv(rows));
    return;
  }

  res.type("application/xml; charset=utf-8");
  res.send(metaXml(rows));
});

export default router;
