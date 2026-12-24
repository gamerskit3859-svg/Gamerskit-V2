"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { OfferLink } from "@/components/OfferLink";
import type { OfferBannerItem } from "@/lib/api";
import { optimizeCloudinaryImage } from "@/lib/images";
import { cn } from "@/lib/cn";

const TURN_MS = 5000;
const ARROW_CLASS =
  "absolute top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/30 text-white backdrop-blur transition hover:bg-black/50 sm:flex";

/**
 * The horizontal offer banner: one picture, or several that turn by
 * themselves. Built on the browser's own sideways scrolling, so swiping is
 * smooth and a swipe never counts as a tap on the link.
 */
export function OfferBanner({ offers }: { offers: OfferBannerItem[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const many = offers.length > 1;

  function goTo(next: number) {
    const el = track.current;
    if (!el) return;
    el.scrollTo({
      left: ((next + offers.length) % offers.length) * el.clientWidth,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }

  useEffect(() => {
    if (!many || held || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Repeats, so a turn the shopper interrupted halfway is tried again.
    const id = window.setInterval(() => {
      const el = track.current;
      el?.scrollTo({
        left: ((index + 1) % offers.length) * el.clientWidth,
        behavior: "smooth",
      });
    }, TURN_MS);
    return () => window.clearInterval(id);
  }, [many, held, index, offers.length]);

  if (offers.length === 0) return null;

  // Phones get the taller shape only when there is a picture made for it.
  const tallOnPhones = offers.some((offer) => offer.mobileImageUrl);

  return (
    <div
      role="group"
      aria-label="Offers"
      className="fixed-colors relative overflow-hidden rounded-[var(--radius-xl)] bg-bg-soft"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={(e) => setHeld(e.target.matches(":focus-visible"))}
      onBlur={() => setHeld(false)}
    >
      <div
        ref={track}
        onScroll={(e) =>
          setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))
        }
        className={cn(
          "no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain",
          tallOnPhones ? "aspect-[2/1] md:aspect-[16/5]" : "aspect-[16/5]",
        )}
      >
        {offers.map((offer) => {
          const alt = offer.title || "Special offer";
          return (
            <OfferLink
              key={offer._id}
              href={offer.link}
              draggable={false}
              className="relative block h-full w-full shrink-0 snap-start snap-always overflow-hidden"
            >
              {/* In the taller phone shape a wide picture is shown whole, not cut,
                  over a blurred copy of itself. */}
              {tallOnPhones && !offer.mobileImageUrl && (
                <Image
                  src={optimizeCloudinaryImage(offer.imageUrl, "f_auto,q_auto,c_limit,w_200")}
                  alt=""
                  fill
                  sizes="200px"
                  draggable={false}
                  className="scale-125 object-cover blur-lg md:hidden"
                />
              )}
              <Image
                src={optimizeCloudinaryImage(offer.imageUrl, "f_auto,q_auto,c_limit,w_1920")}
                alt={alt}
                fill
                sizes="(max-width: 1280px) 100vw, 1216px"
                draggable={false}
                className={cn(
                  offer.mobileImageUrl
                    ? "hidden object-cover md:block"
                    : "object-contain md:object-cover",
                )}
              />
              {offer.mobileImageUrl && (
                <Image
                  src={optimizeCloudinaryImage(
                    offer.mobileImageUrl,
                    "f_auto,q_auto,c_limit,w_1080",
                  )}
                  alt={alt}
                  fill
                  sizes="100vw"
                  draggable={false}
                  className="object-cover md:hidden"
                />
              )}
            </OfferLink>
          );
        })}
      </div>

      {many && (
        <>
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            className={cn(ARROW_CLASS, "left-3")}
            aria-label="Previous offer"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onClick={() => goTo(index + 1)}
            className={cn(ARROW_CLASS, "right-3")}
            aria-label="Next offer"
          >
            <ChevronRight size={18} />
          </button>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center">
            {offers.map((offer, i) => (
              <button
                key={offer._id}
                type="button"
                onClick={() => goTo(i)}
                aria-label={`Show offer ${i + 1}`}
                aria-current={i === index}
                className="pointer-events-auto px-1 py-2.5"
              >
                <span
                  className={cn(
                    "block h-1.5 rounded-full shadow transition-all",
                    i === index ? "w-6 bg-white" : "w-2 bg-white/60",
                  )}
                />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
