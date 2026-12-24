"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { track } from "@/lib/tracking";
import { getEffectivePrice } from "@/lib/pricing";
import { priceSelection } from "@/lib/variant-display";
import type { Product } from "@/types/shared";

export type SelectedVariants = Record<string, string>;

export type CartVariantSelection = {
  selectedVariants?: SelectedVariants;
  unitPrice?: number;
  variantSku?: string;
};

export type CartLine = {
  id: string;
  productId: string;
  slug: string;
  title: string;
  image: string;
  unitPrice: number;
  quantity: number;
  category: string;
  freeDelivery?: boolean;
  selectedVariants?: SelectedVariants;
  variantSku?: string;
};

type CartState = {
  lines: CartLine[];
  add: (p: Product, qty?: number, selection?: CartVariantSelection) => void;
  remove: (lineId: string) => void;
  setQty: (lineId: string, qty: number) => void;
  clear: () => void;
  /** Take over today's price, name and delivery of these products. */
  update: (products: Product[]) => void;
  subtotal: () => number;
  count: () => number;
};

function variantKey(selectedVariants?: SelectedVariants) {
  if (!selectedVariants || Object.keys(selectedVariants).length === 0) return "";
  return Object.entries(selectedVariants)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}:${value}`)
    .join("|");
}

function trackRemoved(line: CartLine) {
  track({
    event: "RemoveFromCart",
    contentIds: [line.productId],
    contentName: line.title,
    value: line.unitPrice * line.quantity,
    currency: "BDT",
    items: [
      {
        id: line.productId,
        name: line.title,
        category: line.category,
        price: line.unitPrice,
        quantity: line.quantity,
      },
    ],
  });
}

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      lines: [],
      add: (p, qty = 1, selection = {}) =>
        set((s) => {
          const selectedVariants = selection.selectedVariants;
          const id = `${p._id}${variantKey(selectedVariants) ? `::${variantKey(selectedVariants)}` : ""}`;
          const existing = s.lines.find((l) => (l.id ?? l.productId) === id);
          if (existing) {
            return {
              lines: s.lines.map((l) =>
                (l.id ?? l.productId) === id
                  ? {
                      ...l,
                      id,
                      quantity: l.quantity + qty,
                      unitPrice: selection.unitPrice ?? getEffectivePrice(p),
                      freeDelivery: p.freeDelivery === true,
                    }
                  : l,
              ),
            };
          }
          return {
            lines: [
              ...s.lines,
              {
                id,
                productId: p._id,
                slug: p.slug,
                title: p.title,
                image: p.images[0] ?? "",
                unitPrice: selection.unitPrice ?? getEffectivePrice(p),
                quantity: qty,
                category: p.categorySlug || p.category,
                freeDelivery: p.freeDelivery === true,
                selectedVariants,
                variantSku: selection.variantSku,
              },
            ],
          };
        }),
      remove: (lineId) =>
        set((s) => {
          const line = s.lines.find((l) => (l.id ?? l.productId) === lineId);
          if (line) trackRemoved(line);
          return { lines: s.lines.filter((l) => l !== line) };
        }),
      setQty: (lineId, qty) => {
        if (qty <= 0) {
          get().remove(lineId);
          return;
        }
        set((s) => ({
          lines: s.lines.map((l) =>
            (l.id ?? l.productId) === lineId ? { ...l, quantity: qty } : l,
          ),
        }));
      },
      clear: () => set({ lines: [] }),
      update: (products) =>
        set((s) => ({
          lines: s.lines.map((line) => {
            const product = products.find((p) => p._id === line.productId);
            if (!product) return line;
            return {
              ...line,
              title: product.title,
              unitPrice: priceSelection(product, line.selectedVariants ?? {}).unitPrice,
              freeDelivery: product.freeDelivery === true,
            };
          }),
        })),
      subtotal: () =>
        get().lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0),
      count: () => get().lines.reduce((n, l) => n + l.quantity, 0),
    }),
    {
      name: "gk-cart-v1",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
