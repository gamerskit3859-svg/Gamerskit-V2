"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/cn";

export type StockChange = { change: number } | { to: number };

/** Taps are gathered for this long, so five quick ones make one history line. */
const GATHER_MS = 700;

const BUTTON =
  "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-fg-soft transition-colors hover:bg-bg-soft hover:text-foreground active:scale-95 @4xl:h-8 @4xl:w-8";

/** Minus, the number itself to type over, and plus. Saves by itself. */
export function StockStepper({
  value,
  label,
  onSave,
}: {
  value: number;
  /** What is being counted, for screen readers. */
  label: string;
  /** Resolves once saved and `value` is up to date. Reports its own errors. */
  onSave: (change: StockChange) => Promise<void>;
}) {
  const [pending, setPending] = useState(0);
  const [typed, setTyped] = useState<string | null>(null);
  const unsent = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  });

  const send = useCallback(async () => {
    clearTimeout(timer.current);
    const change = unsent.current;
    if (change === 0) return;
    unsent.current = 0;
    await save.current({ change });
    setPending((n) => n - change);
  }, []);
  // Leaving the page before the timer runs out must not lose the taps.
  useEffect(() => () => void send(), [send]);

  const step = (by: number) => {
    unsent.current += by;
    setPending((n) => n + by);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send(), GATHER_MS);
  };

  const shown = value + pending;
  const finishTyping = async () => {
    const text = typed?.trim() ?? "";
    if (/^-?\d{1,5}$/.test(text) && Number(text) !== shown) {
      await send();
      await save.current({ to: Number(text) });
    }
    setTyped(null);
  };

  return (
    <div className="inline-flex shrink-0 items-center rounded-full border border-line-strong bg-white p-0.5">
      <button
        type="button"
        className={BUTTON}
        aria-label={`One less: ${label}`}
        onClick={() => step(-1)}
      >
        <Minus size={15} strokeWidth={2} />
      </button>
      <input
        className={cn(
          "h-8 w-11 rounded-md bg-transparent text-center text-base font-semibold tabular-nums outline-none focus:bg-bg-soft @4xl:text-sm",
          shown < 0 && "text-red-600",
        )}
        inputMode="numeric"
        aria-label={`In stock: ${label}`}
        value={typed ?? shown}
        onFocus={(e) => {
          setTyped(String(shown));
          const input = e.currentTarget;
          requestAnimationFrame(() => input.select());
        }}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => void finishTyping()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <button
        type="button"
        className={BUTTON}
        aria-label={`One more: ${label}`}
        onClick={() => step(1)}
      >
        <Plus size={15} strokeWidth={2} />
      </button>
    </div>
  );
}
