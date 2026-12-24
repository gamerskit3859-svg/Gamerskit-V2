"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { trackAddToCart } from "@/lib/tracking";
import { formatBDT } from "@/lib/format";
import { optimizeCloudinaryImage } from "@/lib/images";
import {
  defaultSelection,
  optionLabel,
  priceSelection,
  variantGroups,
} from "@/lib/variant-display";
import type { Product } from "@/types/shared";

type Selection = Record<string, string>;

/** More than this on a product page would push the buy buttons too far down. */
const MAX_ON_PRODUCT_PAGE = 3;

/** The add-ons to offer with these products, as set by the admin. */
function useAddOns(productIds: string[]): Product[] {
  const [items, setItems] = useState<Product[]>([]);
  const key = [...new Set(productIds)].sort().join(",");

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    api
      .listAddOns(key.split(","))
      .then((result) => !cancelled && setItems(result.items))
      // Only a suggestion: the page is complete without it.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key]);

  return key ? items : [];
}

function useAddOnSelections() {
  const [chosen, setChosen] = useState<Record<string, Selection>>({});
  const selectionFor = (product: Product) => chosen[product._id] ?? defaultSelection(product);
  return {
    selectionFor,
    select: (product: Product, group: string, value: string) =>
      setChosen((all) => ({
        ...all,
        [product._id]: { ...selectionFor(product), [group]: value },
      })),
  };
}

function addToBag(product: Product, selected: Selection) {
  const { unitPrice, sku } = priceSelection(product, selected);
  useCart.getState().add(product, 1, {
    selectedVariants: Object.keys(selected).length ? selected : undefined,
    unitPrice,
    variantSku: sku || undefined,
  });
  trackAddToCart({ ...product, price: unitPrice, sku: sku || product._id }, 1);
}

/**
 * Add-ons on a product page. Ticked ones go into the bag together with the
 * product, so they count towards the total next to the buy button.
 */
export function useProductAddOns(productId: string) {
  const items = useAddOns([productId]).slice(0, MAX_ON_PRODUCT_PAGE);
  const { selectionFor, select } = useAddOnSelections();
  const [ticked, setTicked] = useState<string[]>([]);
  const picked = items.filter((item) => ticked.includes(item._id));

  return {
    items,
    selectionFor,
    ticked,
    toggle: (id: string) =>
      setTicked((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id])),
    select: (product: Product, group: string, value: string) => {
      select(product, group, value);
      setTicked((ids) => (ids.includes(product._id) ? ids : [...ids, product._id]));
    },
    count: picked.length,
    total: picked.reduce(
      (sum, item) => sum + priceSelection(item, selectionFor(item)).unitPrice,
      0,
    ),
    addTickedToBag: () => {
      picked.forEach((item) => addToBag(item, selectionFor(item)));
      setTicked([]);
    },
  };
}

export function ProductAddOns({
  items,
  ticked,
  toggle,
  selectionFor,
  select,
}: Pick<
  ReturnType<typeof useProductAddOns>,
  "items" | "ticked" | "toggle" | "selectionFor" | "select"
>) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="add-ons-heading">
      <h2 id="add-ons-heading" className="heading text-sm">
        Add to your order
      </h2>
      <ul className="mt-2 divide-y divide-line border-y border-line">
        {items.map((item) => (
          <AddOnRow
            key={item._id}
            product={item}
            selected={selectionFor(item)}
            onSelect={(group, value) => select(item, group, value)}
            action={
              <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                <span className="sr-only">Add {item.title}</span>
                <input
                  type="checkbox"
                  checked={ticked.includes(item._id)}
                  onChange={() => toggle(item._id)}
                  className="h-5 w-5 accent-foreground"
                />
              </label>
            }
          />
        ))}
      </ul>
    </section>
  );
}

/** Add-ons for everything in the bag, added one tap at a time. */
export function CartAddOns() {
  const lines = useCart((state) => state.lines);
  const inBag = new Set(lines.map((line) => line.productId));
  const items = useAddOns([...inBag]).filter((item) => !inBag.has(item._id));
  const { selectionFor, select } = useAddOnSelections();
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="cart-add-ons-heading" className="mt-6">
      <h2 id="cart-add-ons-heading" className="heading text-lg">
        Goes well with your bag
      </h2>
      <ul className="mt-2 divide-y divide-line border-y border-line">
        {items.map((item) => (
          <AddOnRow
            key={item._id}
            product={item}
            selected={selectionFor(item)}
            onSelect={(group, value) => select(item, group, value)}
            action={
              <Button
                variant="secondary"
                className="!px-5"
                aria-label={`Add ${item.title} to bag`}
                onClick={() => addToBag(item, selectionFor(item))}
              >
                Add
              </Button>
            }
          />
        ))}
      </ul>
    </section>
  );
}

function AddOnRow({
  product,
  selected,
  onSelect,
  action,
}: {
  product: Product;
  selected: Selection;
  onSelect: (group: string, value: string) => void;
  action: ReactNode;
}) {
  const { unitPrice, comparePrice, image } = priceSelection(product, selected);
  const picture = image ?? product.images[0];

  return (
    <li className="flex items-center gap-3 py-3">
      <Link href={`/product/${product.slug}`} className="flex min-w-0 flex-1 items-center gap-3">
        <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-sm bg-bg-soft">
          {picture && (
            <Image
              src={optimizeCloudinaryImage(picture, "f_auto,q_auto,c_fill,w_160")}
              alt=""
              fill
              sizes="56px"
              className="object-cover"
            />
          )}
        </span>
        <span className="min-w-0">
          <span className="heading line-clamp-4 text-xs leading-tight md:text-sm md:leading-tight">
            {product.title}
          </span>
          <span className="text-sm font-semibold">{formatBDT(unitPrice)}</span>{" "}
          {comparePrice && <s className="text-xs text-fg-muted">{formatBDT(comparePrice)}</s>}
        </span>
      </Link>
      {variantGroups(product).map((group) => (
        <select
          key={group.name}
          aria-label={`${group.name} for ${product.title}`}
          value={selected[group.name]}
          onChange={(e) => onSelect(group.name, e.target.value)}
          className="h-11 max-w-24 shrink-0 rounded-sm border border-line-strong bg-background px-2 text-sm"
        >
          {group.options.map((option) => (
            <option key={option.value} value={option.value}>
              {optionLabel(group, option.value)}
            </option>
          ))}
        </select>
      ))}
      {action}
    </li>
  );
}
