import type { MetadataRoute } from "next";
import { api } from "@/lib/api";
import { SITE_URL, absoluteUrl, productPath } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Next writes addresses as they are, and one bare "&" makes the file unreadable. */
function xmlUrl(path: string) {
  return absoluteUrl(path)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: SITE_URL,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: absoluteUrl("/shop"),
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: absoluteUrl("/track"),
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.35,
    },
    {
      url: absoluteUrl("/returns"),
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];

  const [products, categories] = await Promise.all([
    api
      .listProducts({ limit: 1000 })
      .then((result) => result.items)
      .catch(() => []),
    api
      .listCategories()
      .then((result) => result.items)
      .catch(() => []),
  ]);

  // An address with a "/" in its name does not open until the product is saved again.
  const reachable = products.filter((product) => !product.slug.includes("/"));
  const productRoutes: MetadataRoute.Sitemap = reachable.map((product) => ({
    url: xmlUrl(productPath(product.slug)),
    lastModified: product.updatedAt ? new Date(product.updatedAt) : now,
    changeFrequency: "weekly",
    priority: 0.8,
    images: product.images?.slice(0, 1).map((image) => xmlUrl(image)),
  }));

  const categoryRoutes: MetadataRoute.Sitemap = categories
    .filter((category) => category.active !== false && category.slug)
    .map((category) => ({
      url: xmlUrl(`/shop?category=${encodeURIComponent(category.slug)}`),
      lastModified: category.updatedAt ? new Date(category.updatedAt) : now,
      changeFrequency: "daily",
      priority: category.featured ? 0.75 : 0.65,
      images: category.image ? [xmlUrl(category.image)] : undefined,
    }));

  return [...staticRoutes, ...categoryRoutes, ...productRoutes];
}
