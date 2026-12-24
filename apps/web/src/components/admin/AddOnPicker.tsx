"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { Input } from "@/components/ui";
import { api } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { formatBDT } from "@/lib/format";
import { getEffectivePrice } from "@/lib/pricing";
import type { Product } from "@/types/shared";

/** The shop shows at most this many, so there is no use picking more. */
const MAX_ADD_ONS = 6;
const MAX_RESULTS = 8;

async function loadAllProducts(): Promise<Product[]> {
  const token = getAdminToken();
  if (!token) return [];
  const all: Product[] = [];
  for (let page = 1; page <= 20; page++) {
    const { items, hasMore } = await api.listProductsAdmin({ page, limit: 100 }, token);
    all.push(...items);
    if (!hasMore) break;
  }
  return all;
}

/** Pick the products to offer alongside a product, or a whole category. */
export function AddOnPicker({
  value,
  onChange,
  excludeId,
  hint,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  /** The product being edited: it can't be its own add-on. */
  excludeId?: string;
  hint: string;
}) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    loadAllProducts()
      .then((items) => !cancelled && setProducts(items))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const term = search.trim().toLowerCase();
  const matches = term
    ? (products ?? [])
        .filter(
          (product) =>
            product._id !== excludeId &&
            !value.includes(product._id) &&
            product.title.toLowerCase().includes(term),
        )
        .slice(0, MAX_RESULTS)
    : [];
  const full = value.length >= MAX_ADD_ONS;

  return (
    <fieldset className="min-w-0 rounded-lg border border-line p-4">
      <legend className="px-1 text-xs font-medium uppercase tracking-wide text-fg-soft">
        Add-ons
      </legend>
      <p className="text-xs text-fg-soft">
        {hint} The product page shows the first 3, the cart shows all.
      </p>

      {value.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {value.map((id) => {
            const product = products?.find((item) => item._id === id);
            return (
              <li key={id} className="flex items-center gap-3 py-2">
                {product ? (
                  <ProductLine product={product} />
                ) : (
                  <span className="flex-1 text-sm text-fg-soft">
                    {products ? "Deleted product" : "Loading…"}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onChange(value.filter((other) => other !== id))}
                  aria-label={`Remove ${product?.title ?? "add-on"}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fg-soft hover:bg-bg-soft hover:text-foreground"
                >
                  <X size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {failed ? (
        <p className="mt-3 text-sm text-red-600">
          The product list didn&apos;t load. Reload the page to change add-ons.
        </p>
      ) : full ? (
        <p className="mt-3 text-xs text-fg-soft">
          {MAX_ADD_ONS} is the most the shop shows. Remove one to add another.
        </p>
      ) : (
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            // Enter would submit the form this sits in.
            if (e.key === "Enter") e.preventDefault();
          }}
          placeholder={products ? "Search products to add" : "Loading products…"}
          aria-label="Search products to add as add-ons"
          className="mt-3"
        />
      )}

      {term && !full && products && (
        <ul className="mt-2 divide-y divide-line" aria-label="Matching products">
          {matches.map((product) => (
            <li key={product._id}>
              <button
                type="button"
                onClick={() => {
                  onChange([...value, product._id]);
                  setSearch("");
                }}
                className="flex w-full items-center gap-3 rounded-sm py-2 text-left hover:bg-bg-soft"
              >
                <ProductLine product={product} />
                <Plus size={16} className="mr-2.5 shrink-0" />
              </button>
            </li>
          ))}
          {matches.length === 0 && (
            <li className="py-2 text-sm text-fg-soft">
              No other product matches “{search.trim()}”.
            </li>
          )}
        </ul>
      )}
    </fieldset>
  );
}

function ProductLine({ product }: { product: Product }) {
  return (
    <>
      <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-sm bg-bg-soft">
        {product.images[0] && (
          <Image src={product.images[0]} alt="" fill sizes="40px" className="object-cover" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{product.title}</span>
        <span className="block text-xs text-fg-soft">
          {formatBDT(getEffectivePrice(product))}
          {product.isActive === false && " · hidden, so shoppers won’t see it"}
        </span>
      </span>
    </>
  );
}
