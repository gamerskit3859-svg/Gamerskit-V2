"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { X } from "lucide-react";
import { OfferLink } from "@/components/OfferLink";
import type { PopupBannerSettings } from "@/lib/api";
import { optimizeCloudinaryImage } from "@/lib/images";

const SEEN_KEY = "gk:popup-seen";
const DAY_MS = 24 * 60 * 60 * 1000;

/** A new picture counts as a new popup, so everyone sees the next offer. */
function alreadySeen({ frequency, imageUrl }: PopupBannerSettings): boolean {
  if (frequency === "always") return false;
  try {
    if (frequency === "visit") return sessionStorage.getItem(SEEN_KEY) === imageUrl;
    const seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "null");
    const wait = frequency === "week" ? 7 * DAY_MS : DAY_MS;
    return seen?.imageUrl === imageUrl && Date.now() - seen.at < wait;
  } catch {
    return false;
  }
}

function rememberSeen(imageUrl: string) {
  try {
    sessionStorage.setItem(SEEN_KEY, imageUrl);
    localStorage.setItem(SEEN_KEY, JSON.stringify({ imageUrl, at: Date.now() }));
  } catch {
    // Private browsing may refuse; the popup then simply shows again.
  }
}

/** The square popup on the home page, a few seconds after it opens. */
export function PopupBanner({ popup }: { popup: PopupBannerSettings }) {
  const [due, setDue] = useState(false);

  useEffect(() => {
    if (alreadySeen(popup)) return;
    const id = window.setTimeout(() => setDue(true), popup.delaySeconds * 1000);
    return () => window.clearTimeout(id);
  }, [popup]);

  if (!due) return null;
  return (
    <PopupDialog
      popup={popup}
      onOpen={() => rememberSeen(popup.imageUrl)}
      onClose={() => setDue(false)}
    />
  );
}

/** Opens by itself once its picture has loaded, so it never appears empty. */
export function PopupDialog({
  popup,
  onOpen,
  onClose,
  preview = false,
}: {
  popup: PopupBannerSettings;
  onOpen?: () => void;
  onClose: () => void;
  /** In the dashboard: tapping the offer closes it instead of leaving the page. */
  preview?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(
    () => () => {
      // Following the link leaves the page with the dialog still open.
      document.body.style.overflow = "";
    },
    [],
  );

  function open() {
    const el = dialog.current;
    if (!el || el.open) return;
    // Something else, such as the sign-in panel, already has the screen.
    if (document.body.style.overflow === "hidden" || document.querySelector("dialog[open]")) {
      onClose();
      return;
    }
    el.showModal();
    el.focus();
    document.body.style.overflow = "hidden";
    onOpen?.();
  }

  function follow(e: MouseEvent) {
    if (preview) e.preventDefault();
    dialog.current?.close();
  }

  const name = popup.title || "Special offer";

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-label={name}
      onClose={() => {
        document.body.style.overflow = "";
        onClose();
      }}
      // The dialog's own box is all content, so this is the backdrop.
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="m-auto w-[min(60vw,260px,calc(100dvh-6rem))] max-w-none overflow-hidden rounded-[var(--radius-xl)] bg-background text-foreground shadow-2xl outline-none transition-[scale,opacity] duration-300 ease-out backdrop:bg-scrim/60 starting:scale-95 starting:opacity-0 motion-reduce:transition-none"
    >
      <OfferLink href={popup.link} onClick={follow} className="relative block aspect-square">
        <Image
          src={optimizeCloudinaryImage(popup.imageUrl, "f_auto,q_auto,c_limit,w_800")}
          alt={name}
          fill
          loading="eager"
          sizes="(max-width: 430px) 60vw, 260px"
          onLoad={open}
          className="object-cover"
        />
      </OfferLink>
      <button
        type="button"
        onClick={() => dialog.current?.close()}
        aria-label="Close"
        className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-scrim/60 text-on-color backdrop-blur transition hover:bg-scrim/80 active:scale-95"
      >
        <X size={18} />
      </button>
    </dialog>
  );
}
