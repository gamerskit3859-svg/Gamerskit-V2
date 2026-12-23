// The shop page's state lives in its URL (/shop?category=…&sort=…), so a view
// can be shared, reloaded and stepped back through. Shared by the server page,
// which renders the first results, and the client browser that takes over.

export const SHOP_PAGE_SIZE = 20;
export const SHOP_TITLE = "Shop Gaming Gear, RC Cars & Jerseys";

export const SHOP_SORTS = [
  { value: "featured", label: "Featured" },
  { value: "latest", label: "Newest" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
] as const;
export type ShopSort = (typeof SHOP_SORTS)[number]["value"];

export const SHOP_FILTERS = [
  { key: "sale", label: "On sale" },
  { key: "free", label: "Free delivery" },
  { key: "fresh", label: "New arrivals" },
] as const;
export type ShopFilter = (typeof SHOP_FILTERS)[number]["key"];

export type ShopQuery = {
  /** Category slug; empty for everything. */
  category: string;
  q: string;
  sort: ShopSort;
} & Record<ShopFilter, boolean>;

export function parseShopQuery(
  get: (name: string) => string | null | undefined,
): ShopQuery {
  const sort = get("sort");
  return {
    category: get("category")?.trim() ?? "",
    q: get("q")?.trim() ?? "",
    sort: SHOP_SORTS.find((option) => option.value === sort)?.value ?? "featured",
    sale: get("sale") === "1",
    free: get("free") === "1",
    fresh: get("fresh") === "1",
  };
}

/** The view's address. Defaults are left out, so it doubles as its cache key. */
export function shopHref(query: ShopQuery): string {
  const params = new URLSearchParams();
  if (query.category) params.set("category", query.category);
  if (query.q) params.set("q", query.q);
  if (query.sort !== "featured") params.set("sort", query.sort);
  for (const { key } of SHOP_FILTERS) if (query[key]) params.set(key, "1");
  const search = params.toString();
  return search ? `/shop?${search}` : "/shop";
}

export function shopApiParams(query: ShopQuery, page = 1) {
  return {
    category: query.category || undefined,
    q: query.q || undefined,
    sort: query.sort === "featured" ? undefined : query.sort,
    onSale: query.sale || undefined,
    freeDelivery: query.free || undefined,
    isNewArrival: query.fresh || undefined,
    page,
    limit: SHOP_PAGE_SIZE,
  };
}
