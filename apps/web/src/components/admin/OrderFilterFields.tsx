"use client";
import type { ReactNode } from "react";
import { Select } from "@/components/ui";
import {
  ORDER_SORT_OPTIONS,
  ORDER_STOCK_OPTIONS,
  type OrderListSort,
  type OrderStockFilter,
  type Product,
} from "@/types/shared";

const SOURCE_OPTIONS = [
  { value: "all", label: "All sources" },
  { value: "storefront", label: "Storefront" },
  { value: "manual", label: "Manual / custom" },
];

export interface OrderFieldFilters {
  source: string;
  productId: string;
  readyStock: OrderStockFilter;
  sort: OrderListSort;
}

/**
 * Stock, sort, product and source. One row of dropdowns on the desktop
 * toolbar; with `labelled`, a form for the phone's filter sheet.
 */
export function OrderFilterFields({
  filters,
  products,
  onChange,
  labelled = false,
}: {
  filters: OrderFieldFilters;
  products: Product[];
  onChange: (patch: Partial<OrderFieldFilters>) => void;
  labelled?: boolean;
}) {
  const field = (
    name: string,
    value: string,
    pick: (value: string) => Partial<OrderFieldFilters>,
    options: ReactNode,
  ) => {
    const select = (
      <Select
        className={labelled ? "h-12" : "h-11 min-w-[120px] flex-1 !pr-1.5"}
        aria-label={labelled ? undefined : name}
        value={value}
        onChange={(e) => onChange(pick(e.target.value))}
      >
        {options}
      </Select>
    );
    return labelled ? (
      <label className="block">
        <span className="mb-1.5 block text-sm text-fg-soft">{name}</span>
        {select}
      </label>
    ) : (
      select
    );
  };
  const list = (options: ReadonlyArray<{ value: string; label: string }>) =>
    options.map((option) => (
      <option key={option.value} value={option.value}>
        {option.label}
      </option>
    ));

  return (
    <>
      {field(
        "Stock",
        filters.readyStock,
        (v) => ({ readyStock: v as OrderStockFilter }),
        list(ORDER_STOCK_OPTIONS),
      )}
      {field(
        "Sort by",
        filters.sort,
        (v) => ({ sort: v as OrderListSort }),
        list(ORDER_SORT_OPTIONS),
      )}
      {products.length > 0 &&
        field(
          "Product",
          filters.productId,
          (v) => ({ productId: v }),
          <>
            <option value="all">All products</option>
            {products.map((product) => (
              <option key={product._id} value={product._id}>
                {product.title}
              </option>
            ))}
          </>,
        )}
      {field("Source", filters.source, (v) => ({ source: v }), list(SOURCE_OPTIONS))}
    </>
  );
}
