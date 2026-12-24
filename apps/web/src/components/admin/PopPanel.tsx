"use client";
import { useRef, type CSSProperties, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

const DESKTOP_WIDTH = 336;

/** Closes the panel an element is in, for choices that finish the job. */
export function closePanel(inside: Element) {
  inside.closest("dialog")?.close();
}

/**
 * A button that opens a small panel: a sheet from the bottom on phones, a
 * dropdown under the button from md up. A native modal dialog, so Escape,
 * focus and tapping outside all work.
 */
export function PopPanel({
  title,
  button,
  buttonLabel,
  buttonClassName,
  children,
}: {
  title: string;
  button: ReactNode;
  /** Spoken name, when the button's own content does not say it all. */
  buttonLabel?: string;
  buttonClassName?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={buttonLabel}
        className={buttonClassName}
        onClick={(e) => {
          const at = e.currentTarget.getBoundingClientRect();
          const right = document.documentElement.clientWidth - DESKTOP_WIDTH - 16;
          const panel = dialog.current;
          panel?.style.setProperty("--panel-top", `${at.bottom + window.scrollY + 8}px`);
          panel?.style.setProperty("--panel-left", `${Math.max(16, Math.min(at.left, right))}px`);
          panel?.showModal();
          // A form can name the field to start typing in.
          panel?.querySelector<HTMLElement>("[data-start]")?.focus();
        }}
      >
        {button}
      </button>
      <dialog
        ref={dialog}
        data-panel
        aria-label={title}
        onClick={(e) => {
          // The dialog's own box is all content, so this is the backdrop.
          if (e.target === e.currentTarget) close();
        }}
        style={{ "--panel-width": `${DESKTOP_WIDTH}px` } as CSSProperties}
        className={cn(
          "fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-lg bg-background text-foreground transition-[translate,opacity] duration-300 ease-out backdrop:bg-scrim/40 starting:translate-y-full motion-reduce:transition-none",
          "md:absolute md:bottom-auto md:left-(--panel-left) md:right-auto md:top-(--panel-top) md:max-h-none md:w-(--panel-width) md:rounded-md md:border md:border-line md:shadow-xl md:duration-150 md:backdrop:bg-transparent md:starting:-translate-y-1 md:starting:opacity-0",
        )}
      >
        <div className="px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 md:px-4 md:pb-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{title}</h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-bg-soft md:h-9 md:w-9"
            >
              <X size={18} strokeWidth={1.8} />
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
