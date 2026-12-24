import type { LucideIcon } from "lucide-react";
import { IconCircle, type IconTone } from "@/components/ui";
import { cn } from "@/lib/cn";

/** A count that is also a filter, as on the order and product lists. */
export function FilterTile({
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
  tone: IconTone;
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
