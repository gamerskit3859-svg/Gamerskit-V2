"use client";
import { useEffect, useRef, useState } from "react";
import { ProductCard } from "@/components/ProductCard";
import type { Product } from "@/types/shared";

const PIXELS_PER_SECOND = 40;
/** After a swipe, how long the strip rests before it moves on by itself. */
const REST_MS = 1500;
/** How quickly a flick dies out: the time it takes to lose about two thirds. */
const FLICK_MS = 325;

/**
 * Products gliding from right to left without end. Shoppers can swipe it, and
 * it waits while they touch it, point at it or tab through it: a moving button
 * is hard to press.
 *
 * The glide is one long transform animation, which the browser runs on the
 * graphics chip in fractions of a pixel. Don't move it with scrollLeft: iPhones
 * round that to whole pixels, so at this speed it visibly stutters.
 *
 * The list is repeated to fill the loop. Only the first one is announced and
 * reached with the keyboard. For shoppers who asked for less motion there is
 * one list in an ordinary sideways scroller, which only moves when swiped.
 */
export function ProductTicker({ products }: { products: Product[] }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [copies, setCopies] = useState(2);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const strip = stripRef.current;
    const track = trackRef.current;
    if (!strip || !track) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const once = requestAnimationFrame(() => setCopies(1));
      return () => cancelAnimationFrame(once);
    }

    let listWidth = 0;
    /** How far the strip has moved, always less than one list. */
    let offset = 0;
    let glide: Animation | null = null;
    let flick = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let visible = false;
    let pointedAt = false;
    let focused = false;
    let finger: { id: number; startX: number; startOffset: number } | null = null;
    let swiped = false;
    let trail: { x: number; time: number }[] = [];

    // Every list looks the same, so skipping a whole list cannot be seen.
    const place = (next: number) => {
      offset = listWidth ? ((next % listWidth) + listWidth) % listWidth : 0;
      track.style.transform = `translate3d(${-offset}px, 0, 0)`;
    };

    const stop = () => {
      cancelAnimationFrame(flick);
      clearTimeout(rest);
      rest = undefined;
      flick = 0;
      if (!glide) return;
      place((Number(glide.currentTime) / 1000) * PIXELS_PER_SECOND);
      glide.cancel();
      glide = null;
    };

    const go = () => {
      if (glide || flick || rest || finger || pointedAt || focused || !visible || !listWidth)
        return;
      glide = track.animate(
        [
          { transform: "translate3d(0, 0, 0)" },
          { transform: `translate3d(${-listWidth}px, 0, 0)` },
        ],
        { duration: (listWidth / PIXELS_PER_SECOND) * 1000, iterations: Infinity },
      );
      glide.currentTime = (offset / PIXELS_PER_SECOND) * 1000;
    };

    const goAfterRest = () => {
      clearTimeout(rest);
      rest = setTimeout(() => {
        rest = undefined;
        go();
      }, REST_MS);
    };

    /** Rolls on after the finger lifts. Speed is in pixels per millisecond. */
    const roll = (speed: number) => {
      let last = performance.now();
      const step = (now: number) => {
        const ms = Math.min(Math.max(now - last, 0), 50);
        last = now;
        place(offset + speed * ms);
        speed *= Math.exp(-ms / FLICK_MS);
        if (Math.abs(speed) > 0.02) {
          flick = requestAnimationFrame(step);
          return;
        }
        flick = 0;
        goAfterRest();
      };
      flick = requestAnimationFrame(step);
    };

    const measure = () => {
      const width = track.firstElementChild?.getBoundingClientRect().width ?? 0;
      if (!width) return;
      // Enough to fill the screen, and one to loop over.
      setCopies(Math.ceil(strip.clientWidth / width) + 1);
      if (width === listWidth) return;
      stop();
      listWidth = width;
      place(offset);
      go();
    };

    const enter = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pointedAt = true;
      stop();
    };
    const leave = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pointedAt = false;
      go();
    };

    // The strip has touch-action: pan-y, so sideways swipes come here and the
    // browser takes over (pointercancel) when the finger goes up or down.
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || finger) return;
      stop();
      swiped = false;
      finger = { id: e.pointerId, startX: e.clientX, startOffset: offset };
      trail = [{ x: e.clientX, time: e.timeStamp }];
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== finger?.id) return;
      if (Math.abs(e.clientX - finger.startX) > 8) swiped = true;
      trail = [
        ...trail.filter((p) => e.timeStamp - p.time < 100),
        { x: e.clientX, time: e.timeStamp },
      ];
      place(finger.startOffset + finger.startX - e.clientX);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== finger?.id) return;
      finger = null;
      const from = trail.find((p) => e.timeStamp - p.time < 100);
      const ms = from ? e.timeStamp - from.time : 0;
      const speed = from && ms > 0 ? (from.x - e.clientX) / ms : 0;
      if (e.type === "pointerup" && Math.abs(speed) > 0.1) roll(Math.max(-4, Math.min(4, speed)));
      else goAfterRest();
    };
    /** Letting go of a swipe is not a tap on the card under the finger. */
    const click = (e: MouseEvent) => {
      if (!swiped) return;
      swiped = false;
      e.preventDefault();
      e.stopPropagation();
    };

    /** Trackpads, and a mouse wheel with Shift. */
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      stop();
      place(offset + e.deltaX * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1));
      goAfterRest();
    };

    // :focus-visible is the keyboard only. A tapped button keeps plain focus,
    // which would stop the strip for good.
    const focusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      const item = target.closest("li");
      if (!item?.parentElement || !target.matches(":focus-visible")) return;
      focused = true;
      stop();
      const left =
        item.getBoundingClientRect().left - item.parentElement.getBoundingClientRect().left;
      place(Math.max(0, left - 20));
    };
    const focusOut = () => {
      focused = false;
      go();
    };

    const resized = new ResizeObserver(measure);
    resized.observe(strip);
    resized.observe(track);
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) go();
      else stop();
    });
    seen.observe(strip);
    const approaching = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNear(true);
      },
      { rootMargin: "600px" },
    );
    approaching.observe(strip);

    const listening = new AbortController();
    const { signal } = listening;
    strip.addEventListener("pointerenter", enter, { signal });
    strip.addEventListener("pointerleave", leave, { signal });
    strip.addEventListener("pointerdown", down, { signal });
    strip.addEventListener("pointermove", move, { signal });
    strip.addEventListener("pointerup", up, { signal });
    strip.addEventListener("pointercancel", up, { signal });
    strip.addEventListener("click", click, { signal, capture: true });
    strip.addEventListener("wheel", wheel, { signal, passive: false });
    strip.addEventListener("focusin", focusIn, { signal });
    strip.addEventListener("focusout", focusOut, { signal });

    return () => {
      stop();
      listening.abort();
      resized.disconnect();
      seen.disconnect();
      approaching.disconnect();
    };
  }, [products]);

  // The browser doesn't see the glide coming, so photos it loads lazily would
  // pop in at the edge. Fetch them all shortly before the strip is on screen.
  useEffect(() => {
    if (!near) return;
    trackRef.current?.querySelectorAll("img").forEach((img) => {
      img.loading = "eager";
    });
  }, [near, copies]);

  return (
    // The edges fade with two overlays. A mask over the moving cards, or the
    // blur behind their badges, would be worked out again for every frame.
    <div className="relative -mx-5 before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:z-10 before:w-5 before:bg-gradient-to-r before:from-background before:to-transparent after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:z-10 after:w-5 after:bg-gradient-to-l after:from-background after:to-transparent lg:mx-0 [&_.glass-dark]:backdrop-filter-none!">
      <div
        ref={stripRef}
        className="no-scrollbar touch-pan-y touch-pinch-zoom overflow-x-clip motion-reduce:touch-auto motion-reduce:overflow-x-auto"
      >
        <div
          ref={trackRef}
          className="flex w-max will-change-transform motion-reduce:will-change-auto"
        >
          {Array.from({ length: copies }, (_, copy) => (
            <ul
              key={copy}
              aria-hidden={copy > 0 || undefined}
              ref={copy > 0 ? skipWithKeyboard : undefined}
              className="flex shrink-0"
            >
              {products.map((product, i) => (
                // The gap is part of each item, so every list is equally wide.
                <li key={product._id} className="grid w-[184px] shrink-0 pr-3 md:w-[284px] md:pr-6">
                  <ProductCard
                    product={product}
                    index={copy * products.length + i}
                    reveal={false}
                  />
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </div>
  );
}

function skipWithKeyboard(list: HTMLUListElement | null) {
  list?.querySelectorAll<HTMLElement>("a, button").forEach((el) => {
    el.tabIndex = -1;
  });
}
