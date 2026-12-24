"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Boxes,
  CircleCheck,
  ClipboardCheck,
  EyeOff,
  History,
  PackageX,
  PackagePlus,
  Search,
  ShoppingCart,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import {
  api,
  apiErrorMessage,
  type CategoryItem,
  type StockBoard,
  type StockProduct,
} from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { cn } from "@/lib/cn";
import { formatBDT } from "@/lib/format";
import { usePersistentFilters, useScrollRestoration } from "@/lib/hooks";
import { getEffectivePrice } from "@/lib/pricing";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { FilterTile } from "@/components/admin/FilterTile";
import { ProductRow, ROW_GRID } from "@/components/admin/stock/ProductRow";
import type { ProductPrices } from "@/components/admin/stock/PriceFields";
import { ReturnsToSort } from "@/components/admin/stock/ReturnsToSort";
import type { StockChange } from "@/components/admin/stock/StockStepper";
import {
  STATE_TONES,
  stockState,
  unitsLeft,
  unitsOf,
  unitsToBuy,
  type StockUnit,
} from "@/components/admin/stock/stock";
import { Button, Input, LinkButton, Loader, Select, type IconTone } from "@/components/ui";

type Show = "all" | "buy" | "low" | "empty" | "ok" | "hidden";

const TILES: Array<{ value: Show; label: string; Icon: LucideIcon; tone: IconTone }> = [
  { value: "all", label: "All products", Icon: Boxes, tone: "neutral" },
  { value: "buy", label: "To buy", Icon: ShoppingCart, tone: STATE_TONES.buy },
  { value: "low", label: "Running low", Icon: TriangleAlert, tone: STATE_TONES.low },
  { value: "empty", label: "None left", Icon: PackageX, tone: STATE_TONES.empty },
  { value: "ok", label: "In stock", Icon: CircleCheck, tone: STATE_TONES.ok },
  { value: "hidden", label: "Hidden", Icon: EyeOff, tone: "neutral" },
];

const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "sold", label: "Best sellers first" },
  { value: "stock_asc", label: "Lowest stock first" },
  { value: "stock_desc", label: "Highest stock first" },
  { value: "title", label: "Name: A to Z" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
] as const;
type Sort = (typeof SORTS)[number]["value"];

const DEFAULT_FILTERS = { show: "all" as Show, category: "all", sort: "newest" as Sort };

/** Which tiles a product counts in. Hidden products only matter if owed. */
function belongsTo(product: StockProduct, units: StockUnit[], show: Show): boolean {
  const hidden = product.isActive === false;
  if (show === "all") return true;
  if (show === "hidden") return hidden;
  const state = stockState(units);
  return state === show && (state === "buy" || !hidden);
}

export default function AdminProductsPage() {
  const [board, setBoard] = useState<StockBoard | null>(null);
  /** Counts the loads, so the list is only put in order again after one. */
  const [loads, setLoads] = useState(0);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // The menu only shows this page after the sign-in check, so never on the server.
  const [q, setQ] = useState(() =>
    typeof window === "undefined"
      ? ""
      : (new URLSearchParams(window.location.search).get("find") ?? ""),
  );
  const { filters, patchFilters, resetFilters, hydrated } = usePersistentFilters(
    "gk:admin:products:list",
    DEFAULT_FILTERS,
  );

  const load = useCallback(async () => {
    const token = getAdminToken();
    if (!token) return;
    try {
      const next = await api.stockBoard(token);
      setBoard(next);
      setLoads((n) => n + 1);
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }, []);
  useEffect(() => {
    const token = getAdminToken();
    if (!token) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only after the answer arrives
    void load();
    void api
      .listCategoriesAdmin(token)
      .then((r) => setCategories(r.items))
      .catch(() => {}); // the list still works without their names
  }, [load]);

  const categoryName = useMemo(
    () => new Map(categories.map((category) => [category._id, category.name])),
    [categories],
  );
  const rows = useMemo(
    () => (board?.items ?? []).map((product) => ({ product, units: unitsOf(product, board!) })),
    [board],
  );

  /** The ids to show, in order, for the filters as they are now. */
  const arrange = () => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const inCategory = new Set([
      filters.category,
      ...categories
        .filter((entry) => entry.parentId === filters.category)
        .map((entry) => entry._id),
    ]);
    const known =
      filters.category === "all" || categoryName.size === 0 || categoryName.has(filters.category);
    const by =
      (value: (row: (typeof rows)[number]) => number) =>
      (a: (typeof rows)[number], b: (typeof rows)[number]) =>
        value(a) - value(b);
    const list = rows.filter(({ product, units }) => {
      const text =
        `${product.title} ${product.slug} ${categoryName.get(product.category) ?? ""}`.toLowerCase();
      return (
        belongsTo(product, units, filters.show) &&
        (filters.category === "all" || !known || inCategory.has(product.category)) &&
        words.every((word) => text.includes(word))
      );
    });
    const sorters: Partial<
      Record<Sort, (a: (typeof rows)[number], b: (typeof rows)[number]) => number>
    > = {
      sold: by((row) => -(board?.sold[row.product._id]?.total ?? 0)),
      stock_asc: by((row) => row.product.stock),
      stock_desc: by((row) => -row.product.stock),
      title: (a, b) => a.product.title.localeCompare(b.product.title),
      price_asc: by((row) => getEffectivePrice(row.product)),
      price_desc: by((row) => -getEffectivePrice(row.product)),
    };
    const sorter = sorters[filters.sort];
    return (sorter ? list.sort(sorter) : list).map((row) => row.product._id);
  };

  // Put in order when the filters change, not on every plus or minus: a row
  // must not jump away while it is being counted.
  const listKey = `${loads}|${categories.length}|${filters.show}|${filters.category}|${filters.sort}|${q}`;
  const [listed, setListed] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  if (board && hydrated && listed.key !== listKey) setListed({ key: listKey, ids: arrange() });

  const ready = board !== null && hydrated;
  useScrollRestoration(`admin:products:${filters.show}:${filters.category}:${filters.sort}`, ready);

  const byId = new Map(rows.map((row) => [row.product._id, row]));
  const shown = listed.ids.flatMap((id) => byId.get(id) ?? []);
  const count = (show: Show) =>
    board ? rows.filter((row) => belongsTo(row.product, row.units, show)).length : undefined;
  const left = rows.reduce((sum, row) => sum + unitsLeft(row.units), 0);
  const worth = rows.reduce(
    (sum, row) => sum + unitsLeft(row.units) * (row.product.buyingPrice ?? 0),
    0,
  );
  const toBuy = shown.reduce((sum, row) => sum + unitsToBuy(row.units), 0);
  const buyCost = shown.reduce(
    (sum, row) => sum + unitsToBuy(row.units) * (row.product.buyingPrice ?? 0),
    0,
  );
  const filtered = filters.show !== "all" || filters.category !== "all" || q.trim() !== "";

  const replace = useCallback((item: StockProduct) => {
    setBoard(
      (prev) =>
        prev && {
          ...prev,
          items: prev.items.map((entry) =>
            entry._id === item._id ? { ...entry, ...item } : entry,
          ),
        },
    );
  }, []);
  const toggle = useCallback((id: string) => setOpenId((now) => (now === id ? null : id)), []);

  const attempt = useCallback(async (what: string, action: (token: string) => Promise<void>) => {
    const token = getAdminToken();
    if (!token) return;
    setError(null);
    try {
      await action(token);
    } catch (err) {
      setError(`${what}: ${apiErrorMessage(err)}`);
    }
  }, []);
  const changeStock = useCallback(
    (product: StockProduct, unit: StockUnit, change: StockChange) =>
      attempt(product.title, async (token) => {
        const body = { productId: product._id, selected: unit.selected, ...change };
        replace((await api.adjustStock(body, token)).item);
      }),
    [attempt, replace],
  );
  const saveProduct = useCallback(
    (product: StockProduct, changes: Partial<ProductPrices & { isActive: boolean }>) =>
      attempt(product.title, async (token) => {
        await api.updateProduct(product._id, changes, token);
        // Only what was sent: stock may have moved on meanwhile.
        replace({ ...changes, _id: product._id } as StockProduct);
      }),
    [attempt, replace],
  );
  const remove = useCallback(
    (product: StockProduct) => {
      if (!confirm(`Delete ${product.title}?`)) return;
      void attempt(product.title, async (token) => {
        await api.deleteProduct(product._id, token);
        setBoard(
          (prev) =>
            prev && { ...prev, items: prev.items.filter((entry) => entry._id !== product._id) },
        );
      });
    },
    [attempt],
  );

  return (
    <div>
      <AdminPageHeader
        title="Products"
        description={
          board
            ? `${left.toLocaleString("en-US")} in stock, worth ${formatBDT(worth)} at buying price`
            : "Counting your stock…"
        }
        actions={
          <>
            <LinkButton href="/admin/products/arrived" variant="secondary">
              <PackagePlus size={16} /> Stock arrived
            </LinkButton>
            <LinkButton href="/admin/products/new">+ New product</LinkButton>
          </>
        }
      >
        <div
          role="group"
          aria-label="Filter by stock"
          className="mt-3 grid grid-cols-3 gap-2 md:mt-6 md:gap-3 lg:grid-cols-6"
        >
          {TILES.map((tile) => (
            <FilterTile
              key={tile.value}
              {...tile}
              count={count(tile.value)}
              selected={filters.show === tile.value}
              onClick={() =>
                patchFilters({ show: filters.show === tile.value ? "all" : tile.value })
              }
            />
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 md:flex md:gap-3">
          <div className="relative col-span-2 md:w-80">
            <Search
              size={16}
              aria-hidden
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-muted"
            />
            <Input
              type="search"
              className="!pl-10"
              placeholder="Search products"
              aria-label="Search products"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <Select
            className="md:!w-auto"
            aria-label="Category"
            value={filters.category}
            onChange={(e) => patchFilters({ category: e.target.value })}
          >
            <option value="all">All categories</option>
            {categories.map((category) => (
              <option key={category._id} value={category._id}>
                {category.parentId ? `– ${category.name}` : category.name}
              </option>
            ))}
          </Select>
          <Select
            className="md:!w-auto"
            aria-label="Order"
            value={filters.sort}
            onChange={(e) => patchFilters({ sort: e.target.value as Sort })}
          >
            {SORTS.map((sort) => (
              <option key={sort.value} value={sort.value}>
                {sort.label}
              </option>
            ))}
          </Select>
        </div>
      </AdminPageHeader>

      {error && (
        <p
          role="alert"
          className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {board && <ReturnsToSort returns={board.returns} onSorted={load} />}

      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-xs text-fg-soft">
        <p>
          {!board
            ? ""
            : filters.show === "buy" && toBuy > 0
              ? `Buy ${toBuy} for waiting customers${buyCost > 0 ? `, about ${formatBDT(buyCost)}` : ""}`
              : `${shown.length} ${shown.length === 1 ? "product" : "products"}`}
        </p>
        <div className="flex gap-4">
          <Link
            href="/admin/products/count"
            className="inline-flex items-center gap-1.5 py-1.5 font-medium hover:text-foreground"
          >
            <ClipboardCheck size={14} /> Count stock
          </Link>
          <Link
            href="/admin/products/history"
            className="inline-flex items-center gap-1.5 py-1.5 font-medium hover:text-foreground"
          >
            <History size={14} /> All changes
          </Link>
        </div>
      </div>

      <div className="@container overflow-hidden rounded-[var(--radius-lg)] border border-line bg-white">
        {!ready ? (
          !error && <Loader />
        ) : shown.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm text-fg-soft">
            <p>
              {filters.show === "buy" && !q
                ? "Nothing to buy. No customer is waiting."
                : "No products here."}
            </p>
            {filtered && (
              <Button
                size="sm"
                variant="secondary"
                className="mt-3"
                onClick={() => {
                  resetFilters();
                  setQ("");
                }}
              >
                Show all products
              </Button>
            )}
          </div>
        ) : (
          <>
            <div
              aria-hidden
              className={cn(
                ROW_GRID,
                "!hidden border-b border-line px-4 py-2.5 text-xs text-fg-soft @4xl:!grid",
              )}
            >
              <span>Product</span>
              <span>Price</span>
              <span>Sold, 30 days</span>
              <span>Stock</span>
              <span>Change</span>
              <span>Shop</span>
            </div>
            <ul>
              {shown.map(({ product }) => (
                <ProductRow
                  key={product._id}
                  product={product}
                  category={categoryName.get(product.category) ?? ""}
                  board={board}
                  open={openId === product._id}
                  onToggle={toggle}
                  onStock={changeStock}
                  onSave={saveProduct}
                  onChanged={replace}
                  onDelete={remove}
                />
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
