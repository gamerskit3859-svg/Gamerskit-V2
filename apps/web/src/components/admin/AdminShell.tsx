"use client";
import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useState, type SyntheticEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Bot,
  Calculator,
  ChevronLeft,
  ClipboardList,
  IdCard,
  Images,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageCircle,
  Moon,
  Package,
  Shapes,
  Sun,
  TicketPercent,
  Truck,
  Users,
  X,
} from "lucide-react";
import { toggleTheme, useTheme } from "@/lib/theme";
import { api } from "@/lib/api";
import { clearAdminToken, setAdminToken } from "@/lib/admin-token";
import { COOKIE_SESSION, useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { UserRole } from "@/types/shared";
import { Loader } from "@/components/ui";

const BOTH: UserRole[] = ["admin", "staff"];
const ADMIN: UserRole[] = ["admin"];

/** The menu, in the order a day goes: sell, stock, money, then the setup. */
const NAV = [
  {
    items: [{ href: "/admin", label: "Dashboard", Icon: LayoutDashboard, roles: ADMIN }],
  },
  {
    title: "Sales",
    items: [
      { href: "/admin/orders", label: "Orders", Icon: ClipboardList, roles: BOTH },
      { href: "/admin/customers", label: "Customers", Icon: Users, roles: BOTH },
      { href: "/admin/coupons", label: "Coupons", Icon: TicketPercent, roles: BOTH },
    ],
  },
  {
    title: "Products",
    items: [
      { href: "/admin/products", label: "Products", Icon: Package, roles: BOTH },
      { href: "/admin/categories", label: "Categories", Icon: Shapes, roles: BOTH },
    ],
  },
  {
    title: "Money",
    items: [
      { href: "/admin/reports", label: "Accounting", Icon: Calculator, roles: ADMIN },
      { href: "/admin/courier", label: "Courier", Icon: Truck, roles: ADMIN },
    ],
  },
  {
    title: "Website",
    items: [
      { href: "/admin/media", label: "Media", Icon: Images, roles: BOTH },
      { href: "/admin/contact", label: "Contact Channels", Icon: MessageCircle, roles: BOTH },
      { href: "/admin/marketing", label: "Marketing", Icon: Megaphone, roles: ADMIN },
    ],
  },
  {
    title: "Settings",
    items: [
      { href: "/admin/staff", label: "Staff & Roles", Icon: IdCard, roles: ADMIN },
      { href: "/admin/claude", label: "Claude", Icon: Bot, roles: ADMIN },
    ],
  },
];

/** Remembers on this device whether the desktop menu is folded to its icons. */
const FOLDED_KEY = "gk:admin:menu-folded";

/** Beside an icon in the menu: fades out when the desktop menu is folded. */
const MENU_TEXT =
  "whitespace-nowrap transition-opacity duration-200 group-data-folded/menu:opacity-0 motion-reduce:transition-none";

/** Staff may open every admin page but the ones the menu keeps for the owner. */
function isStaffAllowedPath(pathname: string) {
  return !NAV.flatMap(({ items }) => items).some(
    ({ href, roles }) => !roles.includes("staff") && isActivePath(pathname, href),
  );
}

function isActivePath(pathname: string, href: string) {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const setSession = useAuth((s) => s.setSession);
  const clearAuth = useAuth((s) => s.clear);
  // Kept current by the profile page, so a saved name shows here at once.
  const user = useAuth((s) => s.user);
  const [token, setToken] = useState<string | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [checking, setChecking] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  // Safe to read while rendering: the menu only shows after the sign-in check,
  // so the server never renders it.
  const [folded, setFolded] = useState(
    () => typeof window !== "undefined" && localStorage.getItem(FOLDED_KEY) === "1",
  );
  const theme = useTheme();
  /** The name shown beside a folded icon, and how far down the screen it is. */
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null);

  const clearAdminSession = useCallback(() => {
    clearAdminToken();
    clearAuth();
  }, [clearAuth]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      setChecking(true);
      setUnauthorized(false);

      try {
        const { user } = await api.me();
        if (cancelled) return;

        if (user.role !== "admin" && user.role !== "staff") {
          clearAdminSession();
          setToken(null);
          setRole(null);
          setUnauthorized(true);
          setChecking(false);
          router.replace("/");
          return;
        }

        setAdminToken();
        setSession({ token: COOKIE_SESSION, user });
        setToken(COOKIE_SESSION);
        setRole(user.role);
      } catch {
        if (!cancelled) {
          clearAdminSession();
          setToken(null);
          setRole(null);
        }
        router.replace(`/?auth=login&next=${encodeURIComponent("/admin")}`);
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [clearAdminSession, router, setSession]);

  useEffect(() => {
    if (role === "staff" && !isStaffAllowedPath(pathname)) {
      router.replace("/admin/orders");
    }
  }, [pathname, role, router]);

  useEffect(() => {
    void Promise.resolve().then(() => setDrawerOpen(false));
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = drawerOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  if (checking) {
    return <Loader page />;
  }

  if (unauthorized) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-fg-muted">
        Redirecting...
      </div>
    );
  }

  if (!token) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-fg-muted">
        Opening sign in...
      </div>
    );
  }

  const toggleFolded = () => {
    setTip(null);
    setFolded(!folded);
    localStorage.setItem(FOLDED_KEY, folded ? "0" : "1");
  };
  const showTip = (e: SyntheticEvent) => {
    const item = (e.target as Element).closest<HTMLElement>("[data-tip]");
    const box = item?.getBoundingClientRect();
    setTip(box ? { text: item!.dataset.tip!, top: box.top + box.height / 2 } : null);
  };
  const hideTip = () => setTip(null);

  const nav = (
    <nav className="flex min-h-0 flex-col px-2">
      {NAV.map(({ title, items }) => {
        const shown = items.filter((n) => !role || n.roles.includes(role));
        if (shown.length === 0) return null;
        return (
          <div
            key={shown[0].href}
            role="group"
            aria-label={title}
            className="flex flex-col gap-0.5"
          >
            {title && (
              // Folded, the name gives way to a line, so the icons stay put.
              <p
                aria-hidden
                className="relative flex h-8 items-end px-4 pb-1 lg:h-7 text-[11px] font-medium text-fg-muted"
              >
                <span className={MENU_TEXT}>{title}</span>
                <span className="absolute inset-x-3 top-1/2 border-t border-line opacity-0 transition-opacity duration-200 group-data-folded/menu:opacity-100 motion-reduce:transition-none" />
              </p>
            )}
            {shown.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                data-tip={n.label}
                aria-current={isActivePath(pathname, n.href) ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 overflow-hidden rounded-lg px-4 py-2.5 text-sm transition-colors lg:py-1.5",
                  isActivePath(pathname, n.href)
                    ? "bg-black text-white"
                    : "text-fg-soft hover:bg-white hover:text-foreground",
                )}
              >
                <n.Icon size={18} strokeWidth={1.8} aria-hidden className="shrink-0" />
                <span className={MENU_TEXT}>{n.label}</span>
              </Link>
            ))}
          </div>
        );
      })}
    </nav>
  );

  const bell = (
    <Link
      href="/admin/notifications"
      aria-label="Notifications"
      title="Notifications"
      className={cn(
        "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line transition-colors",
        isActivePath(pathname, "/admin/notifications")
          ? "bg-black text-white"
          : "bg-bg-soft hover:border-foreground",
      )}
    >
      <Bell size={18} strokeWidth={1.8} aria-hidden />
    </Link>
  );

  const profileActive = isActivePath(pathname, "/admin/profile");
  const profileLink = (
    <Link
      href="/admin/profile"
      data-tip="Your profile"
      className={cn(
        "flex min-w-0 flex-1 items-center gap-3 overflow-hidden rounded-lg px-[7px] py-2 transition-colors group-data-folded/menu:w-full",
        profileActive ? "bg-black text-white" : "hover:bg-white",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold uppercase",
          profileActive ? "bg-white text-black" : "bg-foreground text-background",
        )}
      >
        {(user?.name?.trim() || user?.email || "?").slice(0, 1)}
      </span>
      <span className={cn("min-w-0 text-left", MENU_TEXT)}>
        <span className="block truncate text-sm font-medium">
          {user?.name?.trim() || "Your profile"}
        </span>
        <span
          className={cn(
            "block truncate text-xs",
            profileActive ? "text-white/70" : "text-fg-muted",
          )}
        >
          {user?.email ?? "Edit your details"}
        </span>
      </span>
    </Link>
  );

  const themeText = theme === "dark" ? "Light mode" : "Dark mode";
  const ThemeIcon = theme === "dark" ? Sun : Moon;
  const signOut = () => {
    setLoggingOut(true);
    void api.logout().catch(() => null);
    clearAdminSession();
    setToken(null);
    setDrawerOpen(false);
    router.replace("/?auth=login");
  };

  const footButton =
    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors";
  /** You, dark mode and logout on one row; one above the other when folded. */
  const foot = (
    <div className="flex shrink-0 items-center gap-1 border-t border-line p-2 text-fg-muted group-data-folded/menu:flex-col">
      {profileLink}
      <button
        type="button"
        aria-label={themeText}
        title={folded ? undefined : themeText}
        data-tip={themeText}
        onClick={() => {
          toggleTheme();
          setTip(null);
        }}
        className={cn(footButton, "text-fg-soft hover:bg-white hover:text-foreground")}
      >
        <ThemeIcon size={18} strokeWidth={1.8} aria-hidden />
      </button>
      <button
        type="button"
        aria-label="Logout"
        title={folded ? undefined : "Logout"}
        data-tip="Logout"
        onClick={signOut}
        disabled={loggingOut}
        className={cn(
          footButton,
          "text-red-600 hover:bg-red-50 disabled:cursor-wait disabled:opacity-50",
        )}
      >
        <LogOut size={18} strokeWidth={1.8} aria-hidden />
      </button>
    </div>
  );

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-background lg:flex">
      {/* Backdrop-blur only reads as "glass" when there's colour behind it to
          reveal — this fixed layer gives the translucent sidebar/header/drawer
          something to blur, since the dashboard itself is a flat surface. */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-[#0071e3]/25 blur-[110px]" />
        <div className="absolute left-1/4 top-1/2 h-80 w-80 rounded-full bg-fuchsia-400/15 blur-[110px]" />
        <div className="absolute bottom-0 right-0 h-96 w-96 rounded-full bg-emerald-300/20 blur-[120px]" />
      </div>

      {/* Folded, it is exactly as wide as an icon with its padding, so the icons
          stay put and only the names slide away. */}
      <aside
        data-folded={folded || undefined}
        onPointerOver={folded ? showTip : undefined}
        onPointerLeave={hideTip}
        onFocus={folded ? showTip : undefined}
        onBlur={hideTip}
        className="group/menu z-30 hidden h-screen w-[260px] shrink-0 border-r border-line bg-white/70 backdrop-blur-2xl backdrop-saturate-150 transition-[width] duration-200 ease-out data-folded:w-[67px] motion-reduce:transition-none lg:sticky lg:top-0 lg:block"
      >
        <div className="flex h-full flex-col overflow-hidden">
          <div className="flex h-16 shrink-0 items-center border-b border-line px-5">
            <Link
              href="/"
              data-tip="Open the shop"
              className="flex min-w-0 items-center gap-2 font-semibold tracking-tight"
            >
              <Image
                src="/brand/logo.png"
                alt=""
                width={26}
                height={26}
                className="h-[26px] w-[26px] shrink-0 object-contain dark:invert"
              />
              <span className={MENU_TEXT}>
                GK Shop
                <span className="font-normal text-fg-muted"> · Admin</span>
              </span>
            </Link>
            {/* No room for it folded: opening the menu brings it back. */}
            <div className="ml-auto pr-1 group-data-folded/menu:hidden">{bell}</div>
          </div>
          <div
            onScroll={hideTip}
            className={cn(
              "min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-2",
              folded && "no-scrollbar",
            )}
          >
            {nav}
          </div>
          {foot}
        </div>
        {/* On the edge, so it is in the same place folded or not. */}
        <button
          type="button"
          onClick={toggleFolded}
          aria-expanded={!folded}
          aria-label={folded ? "Open the menu" : "Fold the menu"}
          title={folded ? "Open the menu" : "Fold the menu"}
          className="absolute -right-3.5 top-16 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-white text-fg-soft shadow-sm transition-colors before:absolute before:-inset-2 hover:border-foreground hover:text-foreground"
        >
          <ChevronLeft
            size={16}
            strokeWidth={2}
            className={cn(
              "transition-transform duration-200 motion-reduce:transition-none",
              folded && "rotate-180",
            )}
          />
        </button>
        {tip && (
          <span
            aria-hidden
            style={{ top: tip.top }}
            className="pointer-events-none absolute left-full ml-2 -translate-y-1/2 whitespace-nowrap rounded-sm bg-foreground px-3 py-1.5 text-xs font-medium text-background shadow-lg"
          >
            {tip.text}
          </span>
        )}
      </aside>

      <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-line bg-white/70 px-4 backdrop-blur-2xl backdrop-saturate-150 lg:hidden">
        <Link href="/admin" className="flex min-w-0 items-center gap-2 font-semibold">
          <Image
            src="/brand/logo.png"
            alt=""
            width={24}
            height={24}
            className="h-6 w-6 object-contain dark:invert"
          />
          <span className="truncate">GK Shop Admin</span>
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          {bell}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-bg-soft"
            aria-label="Open admin navigation"
          >
            <Menu size={18} />
          </button>
        </div>
      </header>

      {/* Always on the page, so it can slide out as well as in. While shut it is
          invisible and out of reach. Solid rather than glass: blurring what is
          behind a moving panel stutters on phones. */}
      <div
        inert={!drawerOpen}
        data-open={drawerOpen || undefined}
        className="group/drawer invisible fixed inset-0 z-[1000] transition-[visibility] duration-300 data-open:visible motion-reduce:transition-none lg:hidden"
      >
        <button
          type="button"
          className="absolute inset-0 bg-scrim/40 opacity-0 transition-opacity duration-300 group-data-open/drawer:opacity-100 motion-reduce:transition-none"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close admin navigation"
        />
        <aside
          // A tapped link closes it at once, not when the next page is ready.
          onClick={(e) => {
            if ((e.target as Element).closest("a")) setDrawerOpen(false);
          }}
          className="relative flex h-full min-h-0 w-[min(84vw,320px)] -translate-x-full flex-col bg-bg-soft transition-[translate] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-data-open/drawer:translate-x-0 group-data-open/drawer:shadow-2xl motion-reduce:transition-none"
        >
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-4">
            <Link href="/" className="flex items-center gap-2 font-semibold">
              <Image
                src="/brand/logo.png"
                alt=""
                width={24}
                height={24}
                className="h-6 w-6 object-contain dark:invert"
              />
              <span>GK Shop Admin</span>
            </Link>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-white"
              aria-label="Close admin navigation"
            >
              <X size={18} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto py-3">{nav}</div>
          {foot}
        </aside>
      </div>

      <main className="relative w-full min-w-0 max-w-full flex-1 overflow-x-clip bg-background px-4 py-5 sm:px-6 lg:px-10 lg:py-8 xl:px-12">
        <div className="mx-auto w-full min-w-0 max-w-[1440px]">{children}</div>
      </main>
    </div>
  );
}
