"use client";
import { create } from "zustand";
import { api } from "@/lib/api";
import { shopApiParams, shopHref, type ShopQuery } from "@/lib/shop-query";
import type { Product } from "@/types/shared";

export interface ShopResult {
  items: Product[];
  total: number;
  page: number;
  hasMore: boolean;
  /** When it was fetched; 0 for results that came with the server's HTML. */
  at: number;
}

interface ShopResultsState {
  results: Record<string, ShopResult>;
  /** Views whose last fetch failed. */
  failed: Record<string, boolean>;
}

const FRESH_MS = 5 * 60_000;
const inFlight = new Set<string>();

/**
 * Listings already seen this visit, by shop address. Going back to a category,
 * or back from a product, shows them at once with the scroll position intact.
 */
export const useShopResults = create<ShopResultsState>()(() => ({
  results: {},
  failed: {},
}));

function isFresh(result: ShopResult | undefined) {
  return Boolean(result && Date.now() - result.at < FRESH_MS);
}

function store(key: string, result: ShopResult) {
  useShopResults.setState((state) => ({
    results: { ...state.results, [key]: result },
    failed: { ...state.failed, [key]: false },
  }));
}

/** Keep results the server rendered, unless a fuller recent list is held. */
export function seedShopResult(key: string, result: ShopResult) {
  if (isFresh(useShopResults.getState().results[key])) return;
  store(key, { ...result, at: Date.now() });
}

/** Fetch a view's first page unless it is held already or on its way. */
export async function loadShopResult(query: ShopQuery) {
  const key = shopHref(query);
  if (inFlight.has(key) || isFresh(useShopResults.getState().results[key])) return;
  inFlight.add(key);
  try {
    const { items, total, page, hasMore } = await api.listProducts(shopApiParams(query));
    store(key, { items, total, page, hasMore, at: Date.now() });
  } catch {
    useShopResults.setState((state) => ({ failed: { ...state.failed, [key]: true } }));
  } finally {
    inFlight.delete(key);
  }
}

/** Append the next page to a view. */
export async function loadMoreShopResults(query: ShopQuery) {
  const key = shopHref(query);
  const current = useShopResults.getState().results[key];
  if (!current?.hasMore || inFlight.has(key)) return;
  inFlight.add(key);
  try {
    const next = await api.listProducts(shopApiParams(query, current.page + 1));
    const seen = new Set(current.items.map((item) => item._id));
    store(key, {
      items: [...current.items, ...next.items.filter((item) => !seen.has(item._id))],
      total: next.total,
      page: next.page,
      hasMore: next.hasMore,
      at: current.at,
    });
  } catch {
    useShopResults.setState((state) => ({ failed: { ...state.failed, [key]: true } }));
  } finally {
    inFlight.delete(key);
  }
}
