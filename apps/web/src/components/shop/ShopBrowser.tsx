"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import type { CategoryItem } from "@/lib/api";
import { searchTitle } from "@/lib/seo";
import { track } from "@/lib/tracking";
import { useInfiniteScroll } from "@/lib/hooks";
import {
  loadMoreShopResults,
  loadShopResult,
  seedShopResult,
  useShopResults,
  type ShopResult,
} from "@/lib/shop-results";
import {
  parseShopQuery,
  SHOP_FILTERS,
  SHOP_SORTS,
  SHOP_TITLE,
  shopHref,
  type ShopQuery,
  type ShopSort,
} from "@/lib/shop-query";
import { ProductGrid } from "@/components/ProductGrid";
import { Button } from "@/components/ui";
import { CategoryList, CategoryRail, useHeaderBottom } from "./CategoryPicker";
import { ActiveFilters, FilterChecks, FilterSheet } from "./ShopFilters";

const SEARCH_DELAY_MS = 300;
const GRID = "grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 md:gap-x-5 md:gap-y-8 xl:grid-cols-4";

/** The category with this slug and its parents, outermost first. */
function findPath(categories: CategoryItem[], slug: string): CategoryItem[] {
  for (const category of categories) {
    if (category.slug === slug) return [category];
    const below = findPath(category.subcategories ?? [], slug);
    if (below.length > 0) return [category, ...below];
  }
  return [];
}

const productCount = (n: number) => `${n} product${n === 1 ? "" : "s"}`;

/**
 * The whole shop page. Category, search, sort and filter changes happen in
 * place: the address is updated without a trip to the server, and only the
 * product list is fetched.
 */
export function ShopBrowser({
  categories,
  initial,
}: {
  categories: CategoryItem[];
  /** The first results, already rendered by the server for this address. */
  initial?: { key: string; result: ShopResult };
}) {
  const params = useSearchParams();
  const query = parseShopQuery((name) => params.get(name));
  const key = shopHref(query);

  const held = useShopResults((state) => state.results[key]);
  const failed = useShopResults((state) => state.failed[key]);
  const result = held ?? (initial?.key === key ? initial.result : undefined);

  const path = findPath(categories, query.category);
  const category = path.at(-1);
  const title = category?.name ?? (query.category ? "Shop" : "All products");
  const refined = Boolean(query.q) || SHOP_FILTERS.some((filter) => query[filter.key]);
  const total = categories.reduce((sum, item) => sum + item.productCount, 0);
  const headerBottom = useHeaderBottom();

  // Search text runs ahead of the address while typing; `sentText` is what
  // this box last put there, so only an outside change (back, a removed chip)
  // overwrites what is being typed.
  const [text, setText] = useState(query.q);
  const [sentText, setSentText] = useState(query.q);
  if (query.q !== sentText) {
    setSentText(query.q);
    setText(query.q);
  }
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (initial) seedShopResult(initial.key, initial.result);
  }, [initial]);

  useEffect(() => {
    // The key is the whole query, written as an address.
    const search = new URLSearchParams(key.split("?")[1]);
    void loadShopResult(parseShopQuery((name) => search.get(name)));
  }, [key]);

  useEffect(() => {
    document.title = category ? searchTitle(category.name) : `${SHOP_TITLE} | GK Shop`;
  }, [category]);

  useEffect(() => {
    if (query.q) track({ event: "Search", contentName: query.q, currency: "BDT" });
  }, [query.q]);

  useEffect(() => () => clearTimeout(searchTimer.current), []);

  /** Go to another category: a step the back button returns from. */
  function pick(slug: string) {
    clearTimeout(searchTimer.current);
    setText("");
    setSentText("");
    window.scrollTo({ top: 0, behavior: "instant" });
    const href = shopHref({ ...query, category: slug, q: "" });
    if (href !== key) window.history.pushState(null, "", href);
  }

  /** Narrow or reorder the list being looked at: not a step of its own. */
  function refine(patch: Partial<ShopQuery>) {
    clearTimeout(searchTimer.current);
    const next = { ...query, q: text.trim(), ...patch };
    setSentText(next.q);
    if (next.q !== text.trim()) setText(next.q);
    const href = shopHref(next);
    if (href !== key) window.history.replaceState(null, "", href);
  }

  function type(value: string) {
    setText(value);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      const q = value.trim();
      setSentText(q);
      const now = new URLSearchParams(window.location.search);
      const href = shopHref({ ...parseShopQuery((name) => now.get(name)), q });
      window.history.replaceState(null, "", href);
    }, SEARCH_DELAY_MS);
  }

  const canLoadMore = Boolean(result?.hasMore) && !failed;
  const moreRef = useInfiniteScroll({
    onLoadMore: () => void loadMoreShopResults(query),
    enabled: canLoadMore,
    threshold: 0,
    // Start a screen early, and still load when a fast scroll jumps past it.
    rootMargin: "100000px 0px 600px 0px",
  });

  const picker = {
    categories,
    path,
    hrefFor: (slug: string) => shopHref({ ...query, category: slug, q: "" }),
    onPick: pick,
    onIntent: (slug: string) => void loadShopResult({ ...query, category: slug, q: "" }),
  };
  const expected = refined ? undefined : category ? category.productCount : total;
  const count = result?.total ?? expected;
  const countLabel = count === undefined ? "products" : productCount(count);

  return (
    <div className="w-full max-w-full">
      {categories.length > 0 && <CategoryRail {...picker} />}

      <div className="mx-auto w-full max-w-[1280px] px-5 pb-16 pt-4 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10 lg:px-8 lg:pt-10">
        <aside
          style={{ top: headerBottom + 16, maxHeight: `calc(100dvh - ${headerBottom + 32}px)` }}
          className="no-scrollbar sticky hidden self-start overflow-y-auto transition-[top] duration-200 ease-out lg:block"
        >
          <CategoryList {...picker} total={total} />
          <div className="mt-6 border-t border-line pt-4">
            <p className="px-3 pb-1 text-sm text-fg-soft">Show only</p>
            <FilterChecks query={query} onRefine={refine} />
          </div>
        </aside>

        <div className="min-w-0">
          <div className="flex flex-col-reverse gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <h1 className="heading text-2xl lg:text-4xl">{title}</h1>
              {category?.description && (
                <p className="mt-1 line-clamp-2 text-sm text-fg-soft">{category.description}</p>
              )}
              <p role="status" className="mt-1 text-sm text-fg-soft">
                {count === undefined ? "Searching…" : countLabel}
              </p>
            </div>

            <div className="flex shrink-0 gap-2">
              <label className="relative flex-1 lg:w-64 lg:flex-none">
                <span className="sr-only">
                  {category ? `Search in ${category.name}` : "Search products"}
                </span>
                <Search
                  size={17}
                  strokeWidth={1.8}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-soft"
                />
                {/* 16px on phones: anything smaller makes iOS zoom the page. */}
                <input
                  id="shop-search"
                  type="search"
                  enterKeyHint="search"
                  value={text}
                  onChange={(e) => type(e.target.value)}
                  placeholder={category ? `Search in ${category.name}` : "Search products"}
                  className="h-11 w-full rounded-md border border-line-strong bg-background pl-10 pr-11 text-base transition-colors placeholder:text-fg-muted focus:border-foreground focus:outline-none lg:text-sm [&::-webkit-search-cancel-button]:hidden"
                />
                {text && (
                  <button
                    type="button"
                    onClick={() => refine({ q: "" })}
                    aria-label="Clear search"
                    className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-fg-soft hover:text-foreground"
                  >
                    <X size={16} />
                  </button>
                )}
              </label>
              <FilterSheet query={query} onRefine={refine} countLabel={countLabel} />
              <select
                aria-label="Sort by"
                value={query.sort}
                onChange={(e) => refine({ sort: e.target.value as ShopSort })}
                className="hidden h-11 rounded-md border border-line-strong bg-background px-3 text-sm focus:border-foreground focus:outline-none lg:block"
              >
                {SHOP_SORTS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3 empty:hidden">
            <ActiveFilters query={query} onRefine={refine} />
          </div>

          <div className="mt-5">
            {result ? (
              result.items.length > 0 ? (
                <ProductGrid products={result.items} className={GRID} reveal={false} />
              ) : (
                <EmptyList
                  query={query}
                  title={title}
                  refined={refined}
                  onRefine={refine}
                  onPick={pick}
                />
              )
            ) : failed ? (
              <Notice
                heading="The products didn’t load"
                text="Check your connection and try again."
              >
                <Button onClick={() => void loadShopResult(query)}>Try again</Button>
              </Notice>
            ) : (
              <GridSkeleton count={Math.min(expected || 8, 8)} />
            )}

            {canLoadMore && (
              <div ref={moreRef} className="pt-5">
                <GridSkeleton count={4} />
              </div>
            )}
            {result && result.items.length > 0 && failed && (
              <div className="pt-8 text-center">
                <Button variant="secondary" onClick={() => void loadMoreShopResults(query)}>
                  Load more products
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Card-shaped, so the page doesn't move when the products arrive. */
function GridSkeleton({ count }: { count: number }) {
  return (
    <div className={GRID} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="shimmer overflow-hidden rounded-lg border border-line">
          <div className="aspect-square bg-bg-soft" />
          <div className="space-y-2 p-3 md:p-4">
            <div className="h-3.5 w-4/5 rounded-full bg-bg-soft" />
            <div className="h-3.5 w-1/3 rounded-full bg-bg-soft" />
            <div className="h-9 rounded-full bg-bg-soft" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Notice({
  heading,
  text,
  children,
}: {
  heading: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg bg-bg-soft px-6 py-12 text-center">
      <h2 className="heading text-lg">{heading}</h2>
      <p className="mx-auto mt-1 max-w-sm text-sm text-fg-soft">{text}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  );
}

function EmptyList({
  query,
  title,
  refined,
  onRefine,
  onPick,
}: {
  query: ShopQuery;
  title: string;
  refined: boolean;
  onRefine: (patch: Partial<ShopQuery>) => void;
  onPick: (slug: string) => void;
}) {
  const everywhere = (
    <Button variant={refined ? "secondary" : "primary"} onClick={() => onPick("")}>
      Browse all products
    </Button>
  );
  if (!refined) {
    return (
      <Notice
        heading={query.category ? `Nothing in ${title} yet` : "No products yet"}
        text="New stock is added often. Have a look at the rest of the shop."
      >
        {query.category && everywhere}
      </Notice>
    );
  }
  return (
    <Notice
      heading={query.q ? `No matches for “${query.q}”` : "No products match these filters"}
      text={
        query.category
          ? `Only ${title} was searched. Clear the filters, or look in the whole shop.`
          : "Try a different word, or clear the filters."
      }
    >
      <Button onClick={() => onRefine({ q: "", sale: false, free: false, fresh: false })}>
        Clear {query.q ? "search" : "filters"}
      </Button>
      {query.category && everywhere}
    </Notice>
  );
}
