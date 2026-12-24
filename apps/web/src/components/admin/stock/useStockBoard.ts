"use client";
import { useEffect, useMemo, useState } from "react";
import { api, apiErrorMessage, type StockBoard, type StockProduct } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { unitsOf, type StockUnit } from "./stock";

export interface BoardRow {
  product: StockProduct;
  units: StockUnit[];
}

/** Every product with its countable units, by name. Loaded once. */
export function useStockBoard(): { rows: BoardRow[] | null; error: string | null } {
  const [board, setBoard] = useState<StockBoard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) return;
    let cancelled = false;
    void api
      .stockBoard(token)
      .then((next) => {
        if (!cancelled) setBoard(next);
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = useMemo(
    () =>
      board &&
      board.items
        .map((product) => ({ product, units: unitsOf(product, board) }))
        .sort((a, b) => a.product.title.localeCompare(b.product.title)),
    [board],
  );
  return { rows, error };
}

export function matches(row: BoardRow, query: string): boolean {
  const title = row.product.title.toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => title.includes(word));
}

/** Names one unit across all products. */
export const unitId = (productId: string, unit: StockUnit) => `${productId}|${unit.key}`;

/** Digits only: these boxes count things on a shelf. */
export const digits = (text: string) => text.replace(/\D/g, "").slice(0, 5);
