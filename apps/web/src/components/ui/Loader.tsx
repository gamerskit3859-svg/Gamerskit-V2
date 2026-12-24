import { useId } from "react";
import { cn } from "@/lib/cn";

/* The logo (public/brand/logo.png) as shapes, so its parts can move. */
const RING =
  "M200 100A293 293 0 0 1 630 237H530A202 202 0 0 0 272 161Z" +
  "M555 390H648V571L556 635V562A293 293 0 0 1 200 588L272 526A202 202 0 0 0 555 390Z" +
  "M90 460A293 293 0 0 1 90 228L165 290A202 202 0 0 0 165 398Z";
const ARROW = "M65 37L378 302V386L65 651V531L286 344L65 157Z";
/** Once round behind the ring, clockwise from its first gap. */
const SWEEP = "M159 145A282 282 0 1 1 158 543A282 282 0 0 1 159 145";

export interface LoaderProps {
  /** Fills the screen: for a whole page rather than a list or a panel. */
  page?: boolean;
}

/**
 * The one "loading" sign, for shop and admin alike: the logo's ring sweeps
 * round like a rev counter while its arrow drives through. It waits a moment
 * before showing, so quick loads don't flash. Its motion is in globals.css.
 *
 * Where the shape of what is coming is known, use blocks inside `shimmer`.
 */
export function Loader({ page }: LoaderProps) {
  const ring = useId();
  return (
    <div
      role="status"
      className={cn(
        "gk-loader flex items-center justify-center text-foreground",
        page ? "min-h-[80vh]" : "py-10",
      )}
    >
      <svg viewBox="56 30 600 628" className={page ? "h-16 sm:h-20" : "h-9"} aria-hidden>
        <clipPath id={ring}>
          <path d={RING} />
        </clipPath>
        <path d={RING + ARROW} fill="currentColor" opacity={0.1} />
        <g clipPath={`url(#${ring})`}>
          <path
            d={SWEEP}
            pathLength={100}
            fill="none"
            stroke="currentColor"
            strokeWidth={190}
            className="gk-loader-ring"
          />
        </g>
        <path d={ARROW} fill="currentColor" className="gk-loader-arrow" />
      </svg>
      <span className="sr-only">Loading</span>
    </div>
  );
}
