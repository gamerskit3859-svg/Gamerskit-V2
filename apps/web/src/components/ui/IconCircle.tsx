import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export type IconTone =
  | "neutral"
  | "success"
  | "warning"
  | "info"
  | "danger"
  | "accent";

const TONES: Record<IconTone, string> = {
  neutral: "bg-bg-soft text-fg-soft",
  success: "bg-emerald-50 text-emerald-700",
  warning: "bg-amber-50 text-amber-700",
  info: "bg-sky-50 text-sky-700",
  danger: "bg-red-50 text-red-700",
  accent: "bg-violet-50 text-violet-700",
};

/** A small icon in a tinted circle, for the corner of a number tile. */
export function IconCircle({
  Icon,
  tone,
  className,
  iconClassName,
}: {
  Icon: LucideIcon;
  /** Leave out to set the colours in className. */
  tone?: IconTone;
  className?: string;
  iconClassName?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full md:h-8 md:w-8 xl:h-9 xl:w-9",
        tone && TONES[tone],
        className,
      )}>
      <Icon
        strokeWidth={1.9}
        className={cn("h-3.5 w-3.5 md:h-4 md:w-4 xl:h-[17px] xl:w-[17px]", iconClassName)}
      />
    </span>
  );
}
