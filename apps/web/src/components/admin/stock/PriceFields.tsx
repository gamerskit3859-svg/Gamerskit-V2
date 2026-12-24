"use client";
import { useState } from "react";
import { FieldLabel, Input } from "@/components/ui";
import type { StockProduct } from "@/lib/api";

export type ProductPrices = Pick<StockProduct, "price" | "compareAtPrice" | "buyingPrice">;

/** The three prices, each saved on leaving its box. */
export function PriceFields({
  product,
  onSave,
}: {
  product: StockProduct;
  onSave: (prices: Partial<ProductPrices>) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const sale =
    product.compareAtPrice && product.compareAtPrice > 0 ? product.compareAtPrice : undefined;

  const check = (price: number, discounted: number | undefined) =>
    discounted !== undefined && discounted >= price
      ? "The discounted price has to be lower than the regular price."
      : null;

  return (
    <div>
      <div className="grid grid-cols-3 gap-2 @2xl:max-w-md @2xl:gap-3">
        <PriceField
          key={`price-${product.price}`}
          label="Regular"
          value={product.price}
          onSave={async (next) => {
            const problem = next ? check(next, sale) : "Enter the regular price.";
            setError(problem);
            if (!problem) await onSave({ price: next });
          }}
        />
        <PriceField
          key={`sale-${sale}`}
          label="Discounted"
          value={sale}
          onSave={async (next) => {
            const problem = check(product.price, next);
            setError(problem);
            if (!problem) await onSave({ compareAtPrice: next ?? null });
          }}
        />
        <PriceField
          key={`buying-${product.buyingPrice}`}
          label="Buying"
          value={product.buyingPrice || undefined}
          onSave={async (next) => {
            setError(null);
            await onSave({ buyingPrice: next ?? 0 });
          }}
        />
      </div>
      {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function PriceField({
  label,
  value,
  onSave,
}: {
  label: string;
  value: number | undefined;
  /** An emptied box saves undefined. */
  onSave: (next: number | undefined) => Promise<void>;
}) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  return (
    <FieldLabel label={label}>
      <Input
        inputMode="decimal"
        placeholder="৳"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ""))}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={() => {
          const next = text === "" ? undefined : Number(text);
          if (next !== value && !Number.isNaN(next)) void onSave(next);
        }}
      />
    </FieldLabel>
  );
}
