"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type MouseEvent } from "react";
import { House, LayoutGrid, ShoppingBag, Truck, User, type LucideIcon } from "lucide-react";
import { useCart } from "@/lib/cart";
import { cn } from "@/lib/cn";

/** Pages with their own bottom button, or where nothing should distract. */
export function hasBottomNav(pathname: string) {
  return !pathname.startsWith("/product/") && !pathname.startsWith("/checkout");
}

interface BottomNavProps {
  /** Where Account goes when signed in; null when signed out. */
  accountHref: string | null;
  onSignIn: () => void;
}

/*
 * The open page's item is always this wide and the rest share what is left, so
 * every position is known up front. Moving between pages is then only
 * `translate` and `opacity`, which the browser keeps smooth while the next page
 * is loading. Animating widths, or measuring them, would stutter.
 */
const OPEN = "112px";
const SHUT = `((100cqw - ${OPEN}) / 3)`;
const ICON = 21;
const GLIDE =
  "transition-[translate,opacity,color] duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none";

/**
 * Phones: the main menu, within thumb's reach. A pill where only the open page
 * shows its name, and the bag as a button of its own.
 */
export function BottomNav({ accountHref, onSignIn }: BottomNavProps) {
  const pathname = usePathname();
  const count = useCart((s) => s.lines.reduce((n, line) => n + line.quantity, 0));
  const on = (...paths: string[]) =>
    paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));

  // The menu answers the tap itself; the address only changes once the next
  // page is ready. From then on the address decides again.
  const [tapped, setTapped] = useState<string | null>(null);
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setTapped(null);
  }
  const tap = (label: string) => (e: MouseEvent) => {
    const opensElsewhere = e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
    if (!opensElsewhere) setTapped(label);
  };

  const items = [
    { label: "Home", Icon: House, href: "/", here: pathname === "/" },
    { label: "Shop", Icon: LayoutGrid, href: "/shop", here: on("/shop") },
    { label: "Track", Icon: Truck, href: "/track", here: on("/track", "/order") },
    { label: "Account", Icon: User, href: accountHref, here: on("/account") },
  ];
  const open = tapped ?? (on("/cart") ? "Bag" : items.find((item) => item.here)?.label);
  const openIndex = items.findIndex((item) => item.label === open);

  // Keeps room under the footer and lifts floating buttons. See globals.css.
  useEffect(() => {
    document.body.dataset.bottomNav = "";
    return () => {
      delete document.body.dataset.bottomNav;
    };
  }, []);

  return (
    <nav
      aria-label="Menu"
      className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 flex items-center gap-2.5 md:hidden"
    >
      <div className="@container relative h-14 min-w-0 flex-1 nav-glass rounded-full p-1.5">
        <span
          aria-hidden
          data-pill
          className={cn(
            "absolute left-1.5 top-1.5 h-11 rounded-full bg-black/[0.07] dark:bg-black/15",
            GLIDE,
          )}
          style={{
            width: OPEN,
            // With nothing open here, it fades out on its way to the bag.
            translate: `calc(${openIndex < 0 ? 3 : openIndex} * ${SHUT})`,
            opacity: openIndex < 0 ? 0 : 1,
          }}
        />
        {items.map((item, i) => (
          <NavItem
            key={item.label}
            Icon={item.Icon}
            label={item.label}
            href={item.href}
            open={i === openIndex}
            current={item.here}
            left={
              openIndex >= 0 && i > openIndex
                ? `calc(${i - 1} * ${SHUT} + ${OPEN})`
                : `calc(${i} * ${openIndex < 0 ? "25cqw" : SHUT})`
            }
            width={openIndex < 0 ? "25cqw" : i === openIndex ? OPEN : SHUT}
            onClick={item.href ? tap(item.label) : onSignIn}
          />
        ))}
      </div>
      <Link
        href="/cart"
        data-bag
        onClick={tap("Bag")}
        aria-label={`Bag, ${count} item${count === 1 ? "" : "s"}`}
        aria-current={on("/cart") ? "page" : undefined}
        className={cn(
          "flex h-14 min-w-14 shrink-0 items-center nav-glass-dark justify-center rounded-full px-4 text-sm font-semibold text-white outline-2 outline-offset-2 transition-[scale,outline-color] duration-200 focus-visible:outline-foreground active:scale-95",
          open === "Bag" ? "outline-black/25" : "not-focus-visible:outline-transparent",
        )}
      >
        <ShoppingBag size={ICON} strokeWidth={1.9} />
        {count > 0 && <span className="pl-1.5 tabular-nums">{count}</span>}
      </Link>
    </nav>
  );
}

function NavItem({
  Icon,
  label,
  href,
  open,
  current,
  left,
  width,
  onClick,
}: {
  Icon: LucideIcon;
  label: string;
  /** Without one this is a button. */
  href: string | null;
  /** Highlighted, with its name showing. */
  open: boolean;
  /** The page that is really open, for screen readers. */
  current: boolean;
  left: string;
  width: string;
  onClick: (e: MouseEvent) => void;
}) {
  const className = cn(
    "absolute left-1.5 top-1.5 h-11 rounded-full text-sm font-semibold",
    GLIDE,
    open ? "text-foreground" : "text-foreground/75 active:text-foreground",
  );
  const style = { translate: left, width: `calc(${width})` };
  const content = (
    // The name is always there, so opening it moves nothing else: open, icon and
    // name are centred together; shut, only the icon is.
    <span
      className={cn("pointer-events-none absolute left-0 top-0 flex h-11 items-center", GLIDE)}
      style={{
        translate: open ? `calc(${OPEN} / 2 - 50%)` : `calc(${width} / 2 - ${ICON / 2}px)`,
      }}
    >
      <Icon size={ICON} strokeWidth={1.9} className="shrink-0" />
      <span
        className={cn(
          "whitespace-nowrap pl-2 transition-opacity motion-reduce:transition-none",
          open ? "opacity-100 delay-75 duration-200" : "opacity-0 duration-100",
        )}
      >
        {label}
      </span>
    </span>
  );
  return href ? (
    <Link
      href={href}
      onClick={onClick}
      aria-label={label}
      aria-current={current ? "page" : undefined}
      className={className}
      style={style}
    >
      {content}
    </Link>
  ) : (
    <button type="button" onClick={onClick} aria-label={label} className={className} style={style}>
      {content}
    </button>
  );
}
