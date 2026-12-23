"use client";
import { useLayoutEffect, useRef } from "react";
import { animate, useReducedMotion } from "framer-motion";
import { formatBDT } from "@/lib/format";

/** A price that counts to its new amount when it changes. */
export function AnimatedPrice({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const reduceMotion = useReducedMotion();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || shown.current === value) return;
    const show = (amount: number) => {
      shown.current = amount;
      el.textContent = formatBDT(amount);
    };
    if (reduceMotion) {
      show(value);
      return;
    }
    show(shown.current); // React has just written the new amount
    const counting = animate(shown.current, value, {
      duration: 0.4,
      ease: "easeOut",
      onUpdate: show,
      onComplete: () => show(value),
    });
    return () => counting.stop();
  }, [value, reduceMotion]);

  return (
    <span ref={ref} className={className}>
      {formatBDT(value)}
    </span>
  );
}
