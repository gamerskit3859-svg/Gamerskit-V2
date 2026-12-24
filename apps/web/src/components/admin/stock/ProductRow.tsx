"use client";
import { memo, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ChevronDown,
  ExternalLink,
  History,
  ImageOff,
  PackageOpen,
  PackagePlus,
  Pencil,
  Trash2,
} from "lucide-react";
import type { StockBoard, StockProduct } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatBDT } from "@/lib/format";
import { getEffectivePrice } from "@/lib/pricing";
import { Pill, Switch } from "@/components/ui";
import { DamageForm } from "./DamageForm";
import { PriceFields, type ProductPrices } from "./PriceFields";
import { StockHistory } from "./StockHistory";
import { StockStepper, type StockChange } from "./StockStepper";
import { STATE_TONES, stateText, stockState, unitsOf, type StockUnit } from "./stock";

/** Shared by the rows and the headings above them. The list is the @container. */
export const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 @4xl:grid-cols-[minmax(0,1fr)_6rem_6rem_5.5rem_8.5rem_6rem_1rem] @4xl:gap-x-4";

const ACTION =
  "inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-3.5 text-xs font-medium transition-colors hover:bg-bg-soft @4xl:h-9";

interface ProductRowProps {
  product: StockProduct;
  category: string;
  board: Pick<StockBoard, "sold" | "notSent">;
  open: boolean;
  onToggle: (id: string) => void;
  /** These report their own errors, so they always resolve. */
  onStock: (product: StockProduct, unit: StockUnit, change: StockChange) => Promise<void>;
  onSave: (
    product: StockProduct,
    changes: Partial<ProductPrices & { isActive: boolean }>,
  ) => Promise<void>;
  onChanged: (item: StockProduct) => void;
  onDelete: (product: StockProduct) => void;
}

/** A product on one line; pressing it opens everything that can be done to it. */
export const ProductRow = memo(function ProductRow(props: ProductRowProps) {
  const { product, category, board, open, onToggle, onStock, onSave } = props;
  const units = unitsOf(product, board);
  const single = units.length === 1 && !units[0].key;
  const state = stockState(units);
  const sold = board.sold[product._id]?.total ?? 0;
  const price = getEffectivePrice(product);
  const hidden = product.isActive === false;

  return (
    <li className={cn("border-t border-line first:border-t-0", open && "bg-bg-soft/50")}>
      <div
        className={cn(
          ROW_GRID,
          "relative px-3 py-2.5 transition-colors hover:bg-bg-soft/60 md:px-4",
        )}
      >
        {/* Covers the row; what can be used by itself sits above it. */}
        <button
          type="button"
          aria-expanded={open}
          aria-label={product.title}
          onClick={() => onToggle(product._id)}
          className="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground"
        />
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={cn(
              "relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-bg-soft text-fg-muted",
              hidden && "opacity-50",
            )}
          >
            {product.images?.[0] ? (
              <Image src={product.images[0]} alt="" fill sizes="44px" className="object-cover" />
            ) : (
              <ImageOff size={16} strokeWidth={1.6} />
            )}
          </div>
          <div className="min-w-0">
            <p className={cn("truncate text-sm font-medium", hidden && "text-fg-soft")}>
              {product.title}
            </p>
            <p className="mt-0.5 truncate text-xs text-fg-muted">
              <span className="@4xl:hidden">
                {formatBDT(price)}
                {sold > 0 && ` · ${sold} sold`}
                {hidden && " · Hidden"}
              </span>
              <span className="hidden @4xl:inline">{category}</span>
            </p>
          </div>
        </div>
        <p className="hidden text-sm tabular-nums @4xl:block">
          {formatBDT(price)}
          {price < product.price && (
            <span className="block text-xs text-fg-muted line-through">
              {formatBDT(product.price)}
            </span>
          )}
        </p>
        <p className="hidden text-sm tabular-nums text-fg-soft @4xl:block">{sold || "–"}</p>
        <div>
          <Pill tone={STATE_TONES[state]}>{stateText(units)}</Pill>
        </div>
        <div className="relative hidden @4xl:block">
          {single ? (
            <StockStepper
              value={units[0].stock}
              label={product.title}
              onSave={(change) => onStock(product, units[0], change)}
            />
          ) : (
            <span className="pointer-events-none text-xs text-fg-soft">{units.length} options</span>
          )}
        </div>
        <div className="relative hidden @4xl:block">
          <ShopSwitch product={product} onSave={onSave} />
        </div>
        <ChevronDown
          size={16}
          aria-hidden
          className={cn(
            "pointer-events-none text-fg-muted transition-transform duration-300",
            open && "rotate-180",
          )}
        />
      </div>
      <Unfold open={open}>
        <Details {...props} units={units} single={single} />
      </Unfold>
    </li>
  );
});

/** Slides its content open; the content only exists while it is open. */
function Unfold({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <div
      inert={!open}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && !open) setMounted(false);
      }}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none starting:grid-rows-[0fr] starting:opacity-0",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

function Details({
  product,
  units,
  single,
  onStock,
  onSave,
  onChanged,
  onDelete,
}: ProductRowProps & { units: StockUnit[]; single: boolean }) {
  const [panel, setPanel] = useState<"damage" | "history" | null>(null);
  const toggle = (next: "damage" | "history") => setPanel((now) => (now === next ? null : next));
  // The row on a wide screen already has the only stepper there is.
  const badges = [
    (product.isFeatured ?? product.featured) && "Featured",
    product.isBestSelling && "Best selling",
    product.isNewArrival && "New arrival",
  ].filter((badge) => typeof badge === "string");

  return (
    <div className="space-y-4 px-3 pb-4 pt-1.5 md:px-4">
      <ul className="grid gap-2 @2xl:grid-cols-2 @5xl:grid-cols-3">
        {units.map((unit) => (
          <li
            key={unit.key}
            className={cn(
              "flex items-center justify-between gap-3 rounded-2xl border border-line bg-white py-2 pl-3.5 pr-2",
              single && "@4xl:hidden",
            )}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium" title={unit.label || undefined}>
                {unit.label || "In stock"}
              </p>
              <p className="text-xs text-fg-muted">
                {unit.sold} sold{unit.notSent > 0 && ` · ${unit.notSent} to send`}
              </p>
            </div>
            <StockStepper
              value={unit.stock}
              label={unit.label ? `${product.title}, ${unit.label}` : product.title}
              onSave={(change) => onStock(product, unit, change)}
            />
          </li>
        ))}
      </ul>
      <PriceFields product={product} onSave={(prices) => onSave(product, prices)} />
      <div className="@4xl:hidden">
        <ShopSwitch product={product} onSave={onSave} />
      </div>
      {badges.length > 0 && (
        <p className="text-xs text-fg-muted">On the home page: {badges.join(", ")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Link href={`/admin/products/${product._id}`} className={cn(ACTION, "bg-white")}>
          <Pencil size={14} /> Edit
        </Link>
        <Link
          href={`/admin/products/arrived?product=${product._id}`}
          className={cn(ACTION, "bg-white")}
        >
          <PackagePlus size={14} /> Stock arrived
        </Link>
        <button
          type="button"
          aria-expanded={panel === "damage"}
          onClick={() => toggle("damage")}
          className={cn(ACTION, "bg-white")}
        >
          <PackageOpen size={14} /> Damaged
        </button>
        <button
          type="button"
          aria-expanded={panel === "history"}
          onClick={() => toggle("history")}
          className={cn(ACTION, "bg-white")}
        >
          <History size={14} /> History
        </button>
        <Link href={`/product/${product.slug}`} target="_blank" className={cn(ACTION, "bg-white")}>
          <ExternalLink size={14} /> View in shop
        </Link>
        <button
          type="button"
          onClick={() => onDelete(product)}
          className={cn(ACTION, "bg-white text-red-600")}
        >
          <Trash2 size={14} /> Delete
        </button>
      </div>
      {panel && (
        <div className="rounded-2xl border border-line bg-white px-4 py-3">
          {panel === "damage" ? (
            <DamageForm
              product={product}
              units={units}
              onCancel={() => setPanel(null)}
              onDone={(item) => {
                onChanged(item);
                setPanel("history");
              }}
            />
          ) : (
            <StockHistory productId={product._id} />
          )}
        </div>
      )}
    </div>
  );
}

/** Whether customers can see the product. Unset counts as visible. */
function ShopSwitch({ product, onSave }: Pick<ProductRowProps, "product" | "onSave">) {
  const [busy, setBusy] = useState(false);
  const active = product.isActive !== false;
  return (
    <Switch
      checked={active}
      label={`Show ${product.title} in the shop`}
      disabled={busy}
      onChange={async (isActive) => {
        setBusy(true);
        await onSave(product, { isActive });
        setBusy(false);
      }}
    >
      {active ? "In shop" : "Hidden"}
    </Switch>
  );
}
