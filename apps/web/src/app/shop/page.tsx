import { Suspense } from "react";
import { ShopBanner, ShopBannerLoading } from "@/components/ShopBanner";
import { api } from "@/lib/api";
import { ShopBrowser } from "@/components/shop/ShopBrowser";
import { createMetadata, truncateDescription } from "@/lib/seo";
import { parseShopQuery, SHOP_TITLE, shopApiParams, shopHref } from "@/lib/shop-query";

export const dynamic = "force-dynamic";
export const revalidate = 0;
type ShopSearchParams =
  | Promise<{ category?: string }>
  | Promise<{ [key: string]: string | string[] | undefined }>;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: ShopSearchParams;
}) {
  const params = await searchParams;
  const categorySlug = (params as { category?: string }).category;

  if (categorySlug) {
    try {
      const { item } = await api.getCategoryFresh(categorySlug);
      const description = truncateDescription(
        item.description ||
          `Shop ${item.name} at GK Shop with cash on delivery across Bangladesh.`,
      );

      return createMetadata({
        title: `Shop ${item.name}`,
        description,
        path: `/shop?category=${encodeURIComponent(item.slug)}`,
        keywords: [item.name, `${item.name} Bangladesh`, "GK Shop category"],
        image: item.image || "/brand/logo.png",
      });
    } catch {
      // Fall through to default shop metadata.
    }
  }

  return createMetadata({
    title: SHOP_TITLE,
    description:
      "Browse all GK Shop products including RC drift cars, F1 jerseys, e-sports apparel, and gaming accessories in Bangladesh.",
    path: "/shop",
    keywords: ["shop gaming gear", "RC cars", "F1 jerseys", "Bangladesh"],
  });
}

export default async function ShopPage({
  searchParams,
}: {
  searchParams: ShopSearchParams;
}) {
  const params = (await searchParams) as Record<string, string | string[] | undefined>;
  const query = parseShopQuery((name) => {
    const value = params[name];
    return Array.isArray(value) ? value[0] : value;
  });

  // Either may fail on its own: the browser then fetches the products itself,
  // and the page works without the category menu.
  const [categories, initial] = await Promise.all([
    api
      .listCategoriesFresh()
      .then((r) => r.items)
      .catch(() => []),
    api
      .listProducts(shopApiParams(query))
      .then(({ items, total, page, hasMore }) => ({
        key: shopHref(query),
        result: { items, total, page, hasMore, at: 0 },
      }))
      .catch(() => undefined),
  ]);

  return (
    <ShopBrowser
      categories={categories}
      initial={initial}
      banner={
        <Suspense key="banner" fallback={<ShopBannerLoading />}>
          <ShopBanner />
        </Suspense>
      }
    />
  );
}
