import { useSyncExternalStore } from "react";
import { THEME_KEY } from "@/lib/theme-script";

/**
 * Light or dark, for the shop and the admin alike, remembered on this device.
 * data-theme="dark" on <html> is the only state; the colours are in app/dark.css.
 */
export type Theme = "light" | "dark";

const listeners = new Set<() => void>();
/** The latest choice. The page shows it a moment later, once the fade starts. */
let wanted: Theme | undefined;

function current(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function show(theme: Theme) {
  if (theme === "dark") document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  listeners.forEach((listener) => listener());
}

/** Follows a switch made in another tab. */
function onStorage(event: StorageEvent) {
  if (event.key !== THEME_KEY) return;
  wanted = event.newValue === "dark" ? "dark" : "light";
  show(wanted);
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, current, () => "light");
}

export function toggleTheme() {
  const next: Theme = (wanted ?? current()) === "dark" ? "light" : "dark";
  wanted = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Storage is blocked: it still switches, only for this visit.
  }
  if (
    !document.startViewTransition ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    show(next);
    return;
  }
  // Fades the whole page at once. A second quick tap cuts the first fade short,
  // which rejects `ready`; there is nothing to do about it.
  document.startViewTransition(() => show(next)).ready.catch(() => {});
}
