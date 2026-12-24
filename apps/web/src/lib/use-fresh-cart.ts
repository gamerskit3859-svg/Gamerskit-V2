import { useEffect } from "react";
import { api } from "@/lib/api";
import { useCart } from "@/lib/cart";

/**
 * Bring the bag up to date with the shop. It is kept on the shopper's device
 * for as long as they like, while the server always charges today's price: the
 * two have to show the same total.
 */
export function useFreshCart() {
  useEffect(() => {
    let cancelled = false;
    const slugs = [...new Set(useCart.getState().lines.map((line) => line.slug))];
    void Promise.all(
      // One that is gone stays in the bag; checkout says so by name.
      slugs.map((slug) =>
        api.getProduct(slug).then(
          ({ item }) => item,
          () => null,
        ),
      ),
    ).then((products) => {
      if (!cancelled) useCart.getState().update(products.filter((product) => product !== null));
    });
    return () => {
      cancelled = true;
    };
  }, []);
}
