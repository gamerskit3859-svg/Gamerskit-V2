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
import { FilterTile } from "@/components/admin/FilterTile";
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
      className={cn("grid grid-cols-3 gap-2 md:grid-cols-5 md:gap-3", className)}
    >
      {TILES.map((tile, i) => (
        <FilterTile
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
      <FilterTile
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
