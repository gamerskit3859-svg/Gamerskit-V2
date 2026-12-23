"use client";
import { useState } from "react";
import {
  Ban,
  Banknote,
  ChevronDown,
  CircleCheck,
  Hourglass,
  Inbox,
  PackageCheck,
  PhoneCall,
  PhoneMissed,
  RefreshCw,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { IconCircle } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONES,
  ORDER_STATUSES,
  type OrderStatus,
  type OrderStatusTone,
} from "@/types/shared";

const ICONS: Record<OrderStatus, LucideIcon> = {
  confirmed: CircleCheck,
  called_confirmed: PhoneCall,
  called_no_answer: PhoneMissed,
  waiting_stock: Hourglass,
  exchange: RefreshCw,
  delivered: PackageCheck,
  returned: Undo2,
  cancelled: Ban,
  refunded: Banknote,
};

/** Tiles are narrow below xl, so the long names are cut down there. */
const SHORT_LABELS: Partial<Record<string, string>> = {
  called_confirmed: "Called",
  called_no_answer: "No answer",
  waiting_stock: "Waiting",
};

const TILES = [
  { value: "all", label: "All orders", Icon: Inbox, tone: "neutral" as OrderStatusTone },
  ...ORDER_STATUSES.map((value) => ({
    value: value as string,
    label: ORDER_STATUS_LABELS[value],
    Icon: ICONS[value],
    tone: ORDER_STATUS_TONES[value],
  })),
];

/** The statuses that still need work; phones keep the rest behind More. */
const ALWAYS_SHOWN = 5;

/**
 * Orders per status as tiles, each one a filter. A tile never moves, so its
 * place can be learnt; an empty one only fades.
 */
export function OrderStatusTiles({
  counts,
  value,
  onChange,
  className,
}: {
  /** Orders per status, plus "all". Missing until the first load. */
  counts: Record<string, number>;
  value: string;
  onChange: (next: string) => void;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const hidden = TILES.slice(ALWAYS_SHOWN);
  const chosenHidden = hidden.find((tile) => tile.value === value);
  const hiddenCount = hidden.reduce((n, tile) => n + (counts[tile.value] ?? 0), 0);

  return (
    <div
      role="group"
      aria-label="Filter by status"
      className={cn("grid grid-cols-3 gap-2 md:grid-cols-5 md:gap-3", className)}>
      {TILES.map((tile, i) => (
        <Tile
          key={tile.value}
          label={tile.label}
          shortLabel={SHORT_LABELS[tile.value]}
          Icon={tile.Icon}
          tone={tile.tone}
          count={counts[tile.value]}
          selected={value === tile.value}
          // Tapping the chosen one again goes back to every order.
          onClick={() => onChange(value === tile.value ? "all" : tile.value)}
          className={i >= ALWAYS_SHOWN && !expanded ? "max-md:hidden" : undefined}
        />
      ))}
      <Tile
        label={expanded ? "Less" : (chosenHidden?.label ?? "More")}
        Icon={ChevronDown}
        tone="neutral"
        count={
          expanded || counts.all === undefined
            ? undefined
            : chosenHidden
              ? counts[chosenHidden.value]
              : hiddenCount
        }
        selected={!expanded && chosenHidden !== undefined}
        expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
        className="md:hidden"
      />
    </div>
  );
}

function Tile({
  label,
  shortLabel,
  Icon,
  tone,
  count,
  selected,
  expanded,
  onClick,
  className,
}: {
  label: string;
  shortLabel?: string;
  Icon: LucideIcon;
  tone: OrderStatusTone;
  count: number | undefined;
  selected: boolean;
  /** Only for the tile that opens the rest. */
  expanded?: boolean;
  onClick: () => void;
  className?: string;
}) {
  const opensMore = expanded !== undefined;
  const quiet = !selected && count === 0;
  return (
    <button
      type="button"
      aria-pressed={opensMore ? undefined : selected}
      aria-expanded={expanded}
      aria-label={count === undefined ? label : `${label}, ${count}`}
      onClick={onClick}
      className={cn(
        // The icon sits beside the number, so the name below gets the full width;
        // from xl there is room for it beside both.
        "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1 rounded-md border px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground md:px-4 md:py-3.5",
        selected
          ? "border-foreground bg-foreground text-background"
          : "border-line bg-white hover:border-line-strong",
        className,
      )}>
      <span
        className={cn(
          "text-xl font-semibold leading-7 tabular-nums tracking-tight md:text-2xl md:leading-8",
          quiet && "text-fg-muted",
        )}>
        {count ?? (opensMore ? null : "–")}
      </span>
      <IconCircle
        Icon={Icon}
        tone={selected || opensMore ? undefined : tone}
        className={cn(
          "-mr-1 xl:row-span-2",
          selected && !opensMore && "bg-white/15",
        )}
        iconClassName={cn(
          opensMore && "transition-transform",
          expanded && "rotate-180",
        )}
      />
      <span
        className={cn(
          "col-span-2 mt-0.5 truncate text-xs xl:col-span-1",
          selected ? "text-background/75" : quiet ? "text-fg-muted" : "text-fg-soft",
        )}>
        {shortLabel ? (
          <>
            <span className="xl:hidden">{shortLabel}</span>
            <span className="hidden xl:inline">{label}</span>
          </>
        ) : (
          label
        )}
      </span>
    </button>
  );
}
