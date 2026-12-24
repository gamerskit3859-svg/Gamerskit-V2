"use client";
import { useRef } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { SHOP_FILTERS, SHOP_SORTS, type ShopQuery } from "@/lib/shop-query";

interface ShopFiltersProps {
  query: ShopQuery;
  onRefine: (patch: Partial<ShopQuery>) => void;
}

const NO_FILTERS = { sale: false, free: false, fresh: false } as const;

export function FilterChecks({ query, onRefine }: ShopFiltersProps) {
  return (
    <div>
      {SHOP_FILTERS.map(({ key, label }) => (
        <label
          key={key}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-3 text-sm hover:bg-bg-soft lg:min-h-10"
        >
          <input
            type="checkbox"
            checked={query[key]}
            onChange={(e) => onRefine({ [key]: e.target.checked })}
            className="h-4 w-4 accent-foreground"
          />
          {label}
        </label>
      ))}
    </div>
  );
}

/** What is narrowing the list right now, each removable on its own. */
export function ActiveFilters({ query, onRefine }: ShopFiltersProps) {
  const active = [
    ...(query.q ? [{ label: `“${query.q}”`, off: { q: "" } }] : []),
    ...SHOP_FILTERS.filter(({ key }) => query[key]).map(({ key, label }) => ({
      label,
      off: { [key]: false },
    })),
  ];
  if (active.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {active.map(({ label, off }) => (
        <button
          key={label}
          type="button"
          onClick={() => onRefine(off)}
          aria-label={`Remove ${label}`}
          className="flex h-9 max-w-full items-center gap-1.5 rounded-full border border-line-strong pl-3.5 pr-2.5 text-[13px] hover:border-foreground"
        >
          <span className="truncate">{label}</span>
          <X size={14} className="shrink-0" />
        </button>
      ))}
      {active.length > 1 && (
        <button
          type="button"
          onClick={() => onRefine({ q: "", ...NO_FILTERS })}
          className="h-9 px-2 text-[13px] text-fg-soft underline underline-offset-4 hover:text-foreground"
        >
          Clear all
        </button>
      )}
    </div>
  );
}

/** Phones and tablets: sort and filters in a sheet, applied as they are tapped. */
export function FilterSheet({
  query,
  onRefine,
  countLabel,
}: ShopFiltersProps & { countLabel: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();
  const used =
    SHOP_FILTERS.filter(({ key }) => query[key]).length + (query.sort === "featured" ? 0 : 1);

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-label={used ? `Sort and filter, ${used} in use` : "Sort and filter"}
        className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-line-strong lg:hidden"
      >
        <SlidersHorizontal size={18} strokeWidth={1.8} />
        {used > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1 text-[11px] font-semibold text-background">
            {used}
          </span>
        )}
      </button>

      <dialog
        ref={dialog}
        data-shop-filters
        aria-label="Sort and filter"
        onClick={(e) => {
          // The dialog's own box is all content, so this is the backdrop.
          if (e.target === e.currentTarget) close();
        }}
        className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85dvh] w-full max-w-none translate-y-0 overflow-y-auto rounded-t-lg bg-background text-foreground transition-transform duration-300 ease-out backdrop:bg-scrim/40 starting:translate-y-full motion-reduce:transition-none"
      >
        <div className="mx-auto max-w-lg px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4">
          <div className="flex items-center justify-between">
            <h2 className="heading text-lg">Sort and filter</h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full"
            >
              <X size={20} strokeWidth={1.8} />
            </button>
          </div>

          <fieldset className="mt-2">
            <legend className="text-sm text-fg-soft">Sort by</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {SHOP_SORTS.map(({ value, label }) => (
                <label
                  key={value}
                  className={cn(
                    "flex min-h-12 cursor-pointer items-center justify-center rounded-md border px-3 text-center text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-foreground/40",
                    query.sort === value
                      ? "border-foreground bg-foreground font-medium text-background"
                      : "border-line-strong",
                  )}
                >
                  <input
                    type="radio"
                    name="shop-sort"
                    className="sr-only"
                    checked={query.sort === value}
                    onChange={() => onRefine({ sort: value })}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="mt-5">
            <legend className="text-sm text-fg-soft">Show only</legend>
            <div className="-mx-3 mt-1">
              <FilterChecks query={query} onRefine={onRefine} />
            </div>
          </fieldset>

          <div className="mt-5 flex gap-2">
            {used > 0 && (
              <Button
                variant="secondary"
                onClick={() => onRefine({ sort: "featured", ...NO_FILTERS })}
              >
                Reset
              </Button>
            )}
            <Button onClick={close} className="flex-1">
              Show {countLabel}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
