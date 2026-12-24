import { ProductCard } from "./ProductCard";
import type { Product } from "@/types/shared";

export function ProductGrid({
  products,
  className = "grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-5 md:gap-x-6 md:gap-y-16",
  reveal = true,
}: {
  products: Product[];
  className?: string;
  /** Fade cards in as they scroll into view. */
  reveal?: boolean;
}) {
  return (
    <div className={className}>
      {products.map((p, i) => (
        <ProductCard product={p} key={p._id} index={i} reveal={reveal} />
      ))}
    </div>
  );
}
