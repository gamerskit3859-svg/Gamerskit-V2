import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import type { Product } from "@/types/shared";

// The endpoint gives at most 100 at a time, so the whole catalogue is read page
// by page, up to a sensible end.
const PAGE = 100;
const MAX_PAGES = 10;

/** Every product, hidden ones included, by name. Empty until they are in. */
export function useAllProducts(): Product[] {
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    let cancelled = false;
    const token = getAdminToken();
    if (!token) return;
    void (async () => {
      const found: Product[] = [];
      for (let page = 1; page <= MAX_PAGES && !cancelled; page += 1) {
        const result = await api.listProductsAdmin({ page, limit: PAGE }, token);
        found.push(...result.items);
        if (page >= result.totalPages) break;
      }
      if (!cancelled) setProducts(found.sort((a, b) => a.title.localeCompare(b.title)));
    })().catch(() => {
      // The page works without the list; it only cannot offer any products.
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return products;
}
