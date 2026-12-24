"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { Input, Select } from "@/components/ui";
import { formatBDT } from "@/lib/format";
import {
  defaultSelection,
  groupLabel,
  optionLabel,
  priceSelection,
  variantGroups,
} from "@/lib/variant-display";
import type { Product } from "@/types/shared";

/** The parts of an order line that follow from a product and its options. */
export type ProductChoice = {
  productId?: string;
  selectedVariants?: Record<string, string>;
  variantSku?: string;
  unitPrice: number;
  /** The price before the product's discount. */
  originalPrice?: number;
};

export function chooseProduct(
  product: Product,
  selected = defaultSelection(product),
): ProductChoice {
  const { unitPrice, comparePrice, sku } = priceSelection(product, selected);
  return {
    productId: product._id,
    selectedVariants: Object.keys(selected).length > 0 ? selected : undefined,
    variantSku: sku || undefined,
    unitPrice,
    originalPrice: comparePrice ?? unitPrice,
  };
}

const sameChoice = (a: ProductChoice, b: ProductChoice) =>
  a.productId === b.productId &&
  JSON.stringify(Object.entries(a.selectedVariants ?? {}).sort()) ===
    JSON.stringify(Object.entries(b.selectedVariants ?? {}).sort());

/** One more of a line that is already there, or a new line. */
export function addToLines<T extends ProductChoice & { quantity: number; custom?: boolean }>(
  lines: T[],
  added: T,
): T[] {
  const index = lines.findIndex((line) => !line.custom && sameChoice(line, added));
  if (index < 0) return [...lines, added];
  return lines.map((line, i) => (i === index ? { ...line, quantity: line.quantity + 1 } : line));
}

/** Size, battery and the like for a line. Nothing for a product without options. */
export function LineOptions({
  product,
  selected = {},
  onChange,
}: {
  product?: Product;
  selected?: Record<string, string>;
  onChange: (choice: ProductChoice) => void;
}) {
  const groups = product ? variantGroups(product) : [];
  if (!product || groups.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-2">
      {groups.map((group) => (
        <Select
          key={group.name}
          aria-label={`${groupLabel(group)} of ${product.title}`}
          className="!h-9 !w-auto !py-1 text-xs"
          value={selected[group.name] ?? ""}
          onChange={(e) =>
            onChange(chooseProduct(product, { ...selected, [group.name]: e.target.value }))
          }
        >
          {group.options.map((option) => (
            <option key={option.value} value={option.value}>
              {groupLabel(group)}: {optionLabel(group, option.value)}
            </option>
          ))}
        </Select>
      ))}
    </div>
  );
}

const SHOWN = 20;

/** The search window behind "Add product". */
export function ProductSearch({
  open,
  products,
  onPick,
  onClose,
}: {
  open: boolean;
  products: Product[];
  onPick: (product: Product) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const found = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return products
      .filter((product) => {
        const text = `${product.title} ${product.categorySlug ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .slice(0, SHOWN);
  }, [products, search]);

  function close() {
    setSearch("");
    onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-scrim/40 p-3 py-10 sm:pt-24"
          onClick={close}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Add product"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.25 }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && close()}
            className="glass-strong mx-4 w-full max-w-xl rounded-2xl p-4"
          >
            <div className="flex items-center gap-2">
              <Input
                autoFocus
                className="flex-1"
                placeholder="Search products…"
                aria-label="Search products"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="rounded-full p-2 hover:bg-bg-soft"
              >
                <X size={16} />
              </button>
            </div>
            <ul className="mt-3 max-h-80 overflow-y-auto">
              {found.map((product) => (
                <li key={product._id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-bg-soft"
                    onClick={() => {
                      onPick(product);
                      close();
                    }}
                  >
                    <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded bg-white">
                      {product.images[0] && (
                        <Image
                          src={product.images[0]}
                          alt=""
                          fill
                          sizes="40px"
                          className="object-cover"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-1 text-sm font-medium">{product.title}</span>
                      <span className="block text-xs text-fg-muted">
                        {formatBDT(chooseProduct(product).unitPrice)}
                        {product.isActive === false && " · hidden from the shop"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {found.length === 0 && (
                <li className="p-4 text-center text-sm text-fg-muted">No products found.</li>
              )}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
