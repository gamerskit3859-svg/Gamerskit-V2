"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";

import { api } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { formatBDT } from "@/lib/format";
import { useDebouncedSearch, usePersistentFilters } from "@/lib/hooks";
import {
  PRODUCT_ACTIVE_OPTIONS,
  PRODUCT_SORT_OPTIONS,
} from "@/types/shared";
import type {
  Product,
  ProductActiveFilter,
  ProductListSort,
} from "@/types/shared";
import {
  Button,
  Card,
  Input,
  LinkButton,
  Select,
} from "@/components/ui";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import {
  getProductCategoryValue,
  type ProductCategory,
} from "@/components/admin/ProductEditor";
import { FilterTabs } from "@/components/admin/FilterTabs";
import { cn } from "@/lib/cn";

interface Category {
  _id: string;
  slug: string;
  name: string;
  parentId?: string | null;
}

const PAGE_SIZE = 30;

const FILTERS_STORAGE_KEY = "gk:admin:products:filters";

// Flat and JSON-safe so it can round-trip through localStorage. The search box
// is deliberately not persisted: a stale query would make the list look empty
// on the next visit with no obvious cause.
const DEFAULT_FILTERS = {
  category: "all",
  active: "all" as ProductActiveFilter,
  sort: "newest" as ProductListSort,
};

function stockColor(stock: number): string {
  if (stock > 5) return "text-foreground";
  if (stock > 0) return "text-yellow-700";
  return "text-red-600";
}

function variantTotalStock(product: Product): number {
  const groups = product.variants ?? [];
  if (!groups.some((group) => group.options?.length)) return product.stock;
  return groups.reduce(
    (sum, group) =>
      sum +
      group.options.reduce(
        (optionSum, option) => optionSum + (Number(option.stock) || 0),
        0,
      ),
    0,
  );
}

/**
 * Storefront visibility as a switch rather than a checkbox: it is the one
 * control here that changes what customers can see, and a switch says "this is
 * on / off right now" where a checkbox says "this will be saved". Products that
 * predate the flag have it unset, which counts as visible.
 */
function StorefrontToggle({
  product,
  busy,
  onToggle,
}: {
  product: Product;
  busy: boolean;
  onToggle: () => void;
}) {
  const active = product.isActive !== false;
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={active}
        aria-label={`${active ? "Hide" : "Show"} ${product.title} on the storefront`}
        title={
          active
            ? "Live on the storefront. Click to hide it."
            : "Hidden from the storefront. Click to put it back."
        }
        disabled={busy}
        onClick={onToggle}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
          active ? "bg-emerald-500" : "bg-neutral-300",
        )}
      >
        <span
          className={cn(
            "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
            active ? "translate-x-[18px]" : "translate-x-[2px]",
          )}
        />
      </button>
      <span
        className={cn(
          "text-xs",
          busy
            ? "text-fg-muted"
            : active
              ? "text-emerald-700"
              : "text-fg-muted",
        )}
      >
        {busy ? "Saving…" : active ? "Active" : "Hidden"}
      </span>
    </div>
  );
}

function BackorderBadge({ stock }: { stock: number }) {
  if (stock >= 0) return null;
  return (
    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">
      Backorder: {Math.abs(stock)}
    </span>
  );
}

export default function AdminProductsPage() {
  const [items, setItems] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [categoriesLoading, setCategoriesLoading] = useState(true);

  const {
    value: q,
    setValue: setQ,
    debouncedValue: searchQuery,
  } = useDebouncedSearch("");
  // Kept in localStorage: the category, the sort and the visibility filter used
  // to reset every time the admin opened a product or moved to another page,
  // which meant re-picking them on every return trip.
  const {
    filters,
    patchFilters,
    resetFilters,
    hydrated: filtersReady,
  } = usePersistentFilters(FILTERS_STORAGE_KEY, DEFAULT_FILTERS);
  const { category, active, sort } = filters;

  const filtersActive =
    category !== "all" || active !== "all" || sort !== "newest" || q !== "";

  function clearFilters() {
    setPage(1);
    resetFilters();
    setQ("");
  }

  const categoryTabs = useMemo(
    () => [
      { value: "all", label: "All" },
      ...categories.map((c) => ({ value: c.slug, label: c.name })),
    ],
    [categories],
  );

  // Row range for the footer, so "page 2 of 9" also says which products these
  // are. Mirrors the orders list.
  const firstRow = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastRow = total === 0 ? 0 : firstRow + items.length - 1;

  const [error, setError] = useState<string | null>(null);
  // Which row's storefront toggle is mid-flight, so it can be disabled without
  // freezing the rest of the list.
  const [togglingId, setTogglingId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      setCategoriesLoading(true);

      try {
        const result = await api.listCategoriesFresh();

        if (!cancelled) {
          const topLevel = (result.items as Category[]).filter(
            (c) => !c.parentId,
          );

          setCategories(topLevel);
        }
      } catch (err) {
        if (process.env.NODE_ENV !== "production") {
          console.error("Failed to load categories:", err);
        }

        if (!cancelled) {
          setCategories([]);
        }
      } finally {
        if (!cancelled) {
          setCategoriesLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Hold the first fetch until the saved filters are in: firing now would
    // load the defaults and then immediately throw that page away.
    if (!filtersReady) return;
    let cancelled = false;

    void (async () => {
      setLoading(true);

      try {
        const token = getAdminToken();
        if (!token) throw new Error("Admin token not found.");

        const r = await api.listProductsAdmin({
          q: searchQuery || undefined,
          category: category === "all" ? undefined : category,
          active: active === "all" ? undefined : active,
          sort,
          page,
          limit: PAGE_SIZE,
        }, token);

        if (!cancelled) {
          setItems(r.items);
          setTotal(r.total);
          setTotalPages(Math.max(1, r.totalPages));
        }
      } catch {
        if (!cancelled) {
          setItems([]);
          setTotal(0);
          setTotalPages(1);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [filtersReady, searchQuery, category, active, sort, page]);

  /**
   * Show or hide a product on the storefront without opening the editor. The
   * server is the source of truth for the new value, so the row adopts what
   * came back rather than the value that was sent.
   */
  async function toggleActive(p: Product) {
    const token = getAdminToken();

    if (!token) {
      setError("Admin token not found. Please login again.");
      return;
    }

    const next = p.isActive === false;
    // A row that no longer matches the visibility filter leaves the list, rather
    // than sitting there contradicting the filter above it.
    const stays = active === "all" || (active === "active") === next;
    setTogglingId(p._id);
    setError(null);

    try {
      const r = await api.updateProduct(p._id, { isActive: next }, token);
      setItems((prev) =>
        stays
          ? prev.map((x) => (x._id === p._id ? r.item : x))
          : prev.filter((x) => x._id !== p._id),
      );
      // Keep the footer's "showing N of M" honest when a row drops out.
      if (!stays) setTotal((prev) => Math.max(0, prev - 1));
    } catch (err) {
      setError(
        `Could not ${next ? "activate" : "deactivate"} ${p.title}: ${(err as Error).message}`,
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function remove(p: Product) {
    if (!confirm(`Delete ${p.title}?`)) return;

    const token = getAdminToken();

    if (!token) {
      setError("Admin token not found. Please login again.");
      return;
    }

    await api.deleteProduct(p._id, token);

    setItems((prev) => prev.filter((x) => x._id !== p._id));
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
    >
      <AdminPageHeader
        title="Products"
        description={`${total} products${filtersActive ? " matching these filters" : ""}.`}
        actions={
          <LinkButton href="/admin/products/new">
            <span className="sm:hidden">+ Product</span>
            <span className="hidden sm:inline">+ New product</span>
          </LinkButton>
        }
      >
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

        {/* Category is a tab strip at every width, matching the order list's
            status strip: it is the filter used constantly and the chips make
            the current one visible without opening anything. */}
        <FilterTabs
          className="mt-3"
          label="Filter by category"
          options={categoryTabs}
          value={category}
          disabled={categoriesLoading}
          onChange={(next) => {
            setPage(1);
            patchFilters({ category: next });
          }}
        />

        {/* The rest of the phone filters. Visibility and sort share a row; the
            search box gets one to itself. */}
        <div className="mt-2 md:hidden">
          <Input
            className="!w-full !py-2 !text-sm"
            placeholder="Search title or slug…"
            aria-label="Search products"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
          />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Select
              className="!w-full !py-2 !text-xs"
              aria-label="Filter by storefront visibility"
              value={active}
              onChange={(e) => {
                setPage(1);
                patchFilters({
                  active: e.target.value as ProductActiveFilter,
                });
              }}
            >
              {PRODUCT_ACTIVE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.value === "all" ? "All products" : o.label}
                </option>
              ))}
            </Select>
            <Select
              className="!w-full !py-2 !text-xs"
              aria-label="Sort products"
              value={sort}
              onChange={(e) => {
                setPage(1);
                patchFilters({ sort: e.target.value as ProductListSort });
              }}
            >
              {PRODUCT_SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </div>
          {/* Only when there is something to reset: on a phone an always-on
              disabled button costs a row for nothing. */}
          {filtersActive && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 !w-full"
              onClick={clearFilters}
            >
              Reset filters
            </Button>
          )}
        </div>

        {/* Desktop filters: everything except category, which has its own strip. */}
        <div className="mt-2 hidden flex-wrap items-center gap-3 md:flex">
          <Select
            className="!w-auto"
            aria-label="Filter by storefront visibility"
            value={active}
            onChange={(e) => {
              setPage(1);
              patchFilters({ active: e.target.value as ProductActiveFilter });
            }}
          >
            {PRODUCT_ACTIVE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.value === "all" ? "All products" : o.label}
              </option>
            ))}
          </Select>
          <Select
            className="!w-auto"
            aria-label="Sort products"
            value={sort}
            onChange={(e) => {
              setPage(1);
              patchFilters({ sort: e.target.value as ProductListSort });
            }}
          >
            {PRODUCT_SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <Input
            className="!w-72"
            placeholder="Search title or slug…"
            aria-label="Search products"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={!filtersActive}
            title={
              filtersActive
                ? "Clear the category, visibility, sort and search"
                : "No filters applied"
            }
            onClick={clearFilters}
          >
            Reset filters
          </Button>
        </div>
      </AdminPageHeader>

      <Card tone="soft" padding="none" className="overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-fg-muted">Loading…</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-fg-muted">
            <p>No products match these filters.</p>
            {filtersActive && (
              <Button
                variant="ghost"
                size="sm"
                className="mt-3"
                onClick={clearFilters}
              >
                Reset filters
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* Below md each product becomes a card: six columns, one of them a
                row of badges, will not fit a phone. */}
            <ul className="divide-y divide-line md:hidden">
              {items.map((p) => {
                const productCategoryValue = getProductCategoryValue(
                  p.category as ProductCategory,
                );
                const productCategory = categories.find(
                  (c) =>
                    c._id === productCategoryValue ||
                    c.slug === productCategoryValue,
                );
                const stock = variantTotalStock(p);
                return (
                  <li key={p._id} className="bg-white p-3">
                    <div className="flex items-start gap-3">
                      <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-bg-soft">
                        {p.images?.[0] && (
                          <Image
                            src={p.images[0]}
                            alt=""
                            fill
                            sizes="44px"
                            className="object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{p.title}</p>
                        <p className="truncate text-[11px] capitalize text-fg-muted">
                          {productCategory?.name || "Unknown"}
                          {" · "}
                          <span className="font-mono normal-case">{p.slug}</span>
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold">
                          {formatBDT(p.price)}
                        </p>
                        <p className={cn("text-[11px]", stockColor(stock))}>
                          stock: {stock}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1 text-xs">
                      <BackorderBadge stock={stock} />
                      {p.isActive === false && (
                        <span className="rounded-full bg-neutral-200 px-2 py-0.5 font-medium text-neutral-700">
                          Hidden
                        </span>
                      )}
                      {(p.isFeatured ?? p.featured) && (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                          Featured
                        </span>
                      )}
                      {p.isBestSelling && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-700">
                          Best
                        </span>
                      )}
                      {p.isNewArrival && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-700">
                          New
                        </span>
                      )}
                      {p.readyStock && (
                        <span className="rounded-full bg-sky-100 px-2 py-0.5 font-medium text-sky-700">
                          Ready
                        </span>
                      )}
                      {p.variants?.some((group) => group.options?.length) && (
                        <span className="text-[11px] text-fg-muted">
                          {p.variants.length} variant group
                          {p.variants.length !== 1 ? "s" : ""}
                        </span>
                      )}
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <StorefrontToggle
                        product={p}
                        busy={togglingId === p._id}
                        onToggle={() => toggleActive(p)}
                      />
                      <div className="flex gap-2">
                        <Link
                          href={`/admin/products/${p._id}`}
                          className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium"
                        >
                          Edit
                        </Link>
                        <Link
                          href={`/product/${p.slug}`}
                          target="_blank"
                          className="rounded-lg border border-line px-2.5 py-1.5 text-center text-xs font-medium"
                        >
                          Open ↗
                        </Link>
                        <button
                          type="button"
                          onClick={() => remove(p)}
                          className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-red-600"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="hidden overflow-x-auto md:block">
            <table className="min-w-[980px] w-full text-sm">
              <thead className="bg-white text-left text-xs text-fg-soft">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-4 py-3">Storefront</th>
                  <th className="px-4 py-3">Home sections</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>

              <tbody>
                {items.map((p) => {
                  const productCategoryValue = getProductCategoryValue(
                    p.category as ProductCategory,
                  );

                  const productCategory = categories.find(
                    (c) =>
                      c._id === productCategoryValue ||
                      c.slug === productCategoryValue,
                  );

                  return (
                    <tr
                      key={p._id}
                      className="border-t border-line bg-white hover:bg-bg-soft"
                    >
                      <td className="flex items-center gap-3 px-4 py-3">
                        <div className="relative h-10 w-10 flex-shrink-0 overflow-hidden rounded bg-bg-soft">
                          {p.images?.[0] && (
                            <Image
                              src={p.images[0]}
                              alt=""
                              fill
                              sizes="40px"
                              className="object-cover"
                            />
                          )}
                        </div>

                        <div>
                          <div className="font-medium">{p.title}</div>

                          <div className="font-mono text-xs text-fg-muted">
                            {p.slug}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 capitalize">
                        {productCategory?.name || "Unknown"}
                      </td>

                      <td className="px-4 py-3 font-medium">
                        {formatBDT(p.price)}
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn("text-xs", stockColor(variantTotalStock(p)))}>
                            stock: {variantTotalStock(p)}
                          </span>
                          <BackorderBadge stock={variantTotalStock(p)} />
                        </div>
                        {p.variants?.some((group) => group.options?.length) && (
                          <div className="mt-1 text-[11px] text-fg-muted">
                            {p.variants.length} variant group
                            {p.variants.length !== 1 ? "s" : ""}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <StorefrontToggle
                          product={p}
                          busy={togglingId === p._id}
                          onToggle={() => toggleActive(p)}
                        />
                      </td>

                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap gap-1">
                          {(p.isFeatured ?? p.featured) && (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                              Featured
                            </span>
                          )}
                          {p.isBestSelling && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-700">
                              Best
                            </span>
                          )}
                          {p.isNewArrival && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-700">
                              New
                            </span>
                          )}
                          {p.readyStock && (
                            <span className="rounded-full bg-sky-100 px-2 py-0.5 font-medium text-sky-700">
                              Ready
                            </span>
                          )}
                          {!(p.isFeatured ?? p.featured) &&
                            !p.isBestSelling &&
                            !p.isNewArrival &&
                            !p.readyStock &&
                            "—"}
                        </div>
                      </td>

                      <td className="space-x-3 whitespace-nowrap px-4 py-3 text-right">
                        <Link
                          href={`/product/${p.slug}`}
                          target="_blank"
                          className="text-xs underline underline-offset-4"
                        >
                          Open ↗
                        </Link>

                        <Link
                          href={`/admin/products/${p._id}`}
                          className="text-xs underline"
                        >
                          Edit
                        </Link>

                        <button
                          type="button"
                          onClick={() => remove(p)}
                          className="text-xs text-red-600 underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </Card>

      {!loading && items.length > 0 && (
        <div className="mt-4 flex flex-col gap-3 text-sm text-fg-soft sm:flex-row sm:items-center sm:justify-between">
          <span>
            Showing {firstRow}–{lastRow} of {total}
          </span>
          {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-fg-muted">
              Page {page} of {totalPages}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
          )}
        </div>
      )}

    </motion.div>
  );
}
