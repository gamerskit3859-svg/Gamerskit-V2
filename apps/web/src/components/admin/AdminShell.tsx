"use client";
import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useState, type SyntheticEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Calculator,
  ChevronLeft,
  ClipboardList,
  FilePlus2,
  IdCard,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Package,
  Shapes,
  ShieldCheck,
  Sun,
  TicketPercent,
  Truck,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { toggleTheme, useTheme } from "@/lib/theme";
import { api } from "@/lib/api";
import {
  clearAdminToken,
  setAdminToken,
} from "@/lib/admin-token";
import { useAuth } from "@/lib/auth";
import { COOKIE_SESSION } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { UserRole } from "@/types/shared";

const NAV = [
  { href: "/admin", label: "Dashboard", Icon: LayoutDashboard, roles: ["admin"] },
  { href: "/admin/orders", label: "Orders", Icon: ClipboardList, roles: ["admin", "staff"] },
  { href: "/admin/orders/new", label: "New custom order", Icon: FilePlus2, roles: ["admin", "staff"] },
  { href: "/admin/products", label: "Products", Icon: Package, roles: ["admin", "staff"] },
  { href: "/admin/hero", label: "Hero Section", Icon: Images, roles: ["admin", "staff"] },
  { href: "/admin/contact", label: "Contact Channels", Icon: MessageCircle, roles: ["admin", "staff"] },
  { href: "/admin/categories", label: "Categories", Icon: Shapes, roles: ["admin", "staff"] },
  { href: "/admin/inventory", label: "Inventory", Icon: Warehouse, roles: ["admin", "staff"] },
  { href: "/admin/customers", label: "Customers", Icon: Users, roles: ["admin", "staff"] },
  { href: "/admin/coupons", label: "Coupons", Icon: TicketPercent, roles: ["admin", "staff"] },
  { href: "/admin/reports", label: "Accounting", Icon: Calculator, roles: ["admin", "staff"] },
  { href: "/admin/courier", label: "Courier", Icon: Truck, roles: ["admin"] },
  { href: "/admin/users", label: "Users & Roles", Icon: ShieldCheck, roles: ["admin"] },
  { href: "/admin/staff", label: "Staff", Icon: IdCard, roles: ["admin"] },
  { href: "/admin/notifications", label: "Notifications", Icon: Bell, roles: ["admin", "staff"] },
];

/** Remembers on this device whether the desktop menu is folded to its icons. */
const FOLDED_KEY = "gk:admin:menu-folded";

/** Beside an icon in the menu: fades out when the desktop menu is folded. */
const MENU_TEXT =
  "whitespace-nowrap transition-opacity duration-200 group-data-folded/menu:opacity-0 motion-reduce:transition-none";

function isStaffAllowedPath(pathname: string) {
  if (pathname === "/admin") return false;
  if (pathname === "/admin/accounts" || pathname.startsWith("/admin/accounts/")) {
    return false;
  }
  if (pathname === "/admin/courier" || pathname.startsWith("/admin/courier/")) {
    return false;
  }
  if (pathname === "/admin/users" || pathname.startsWith("/admin/users/")) {
    return false;
  }
  if (pathname === "/admin/staff" || pathname.startsWith("/admin/staff/")) {
    return false;
  }
  return pathname.startsWith("/admin/");
}

function isActivePath(pathname: string, href: string) {
  if (href === "/admin") return pathname === "/admin";
  if (href === "/admin/orders") {
    return (
      pathname === "/admin/orders" ||
      (pathname.startsWith("/admin/orders/") && pathname !== "/admin/orders/new")
    );
  }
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
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-fg-muted">
        Loading admin…
      </div>
    );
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
    <nav className="flex min-h-0 flex-col gap-1 px-2">
      {NAV.filter((n) => !role || n.roles.includes(role)).map((n) => {
        const active = isActivePath(pathname, n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            data-tip={n.label}
            className={cn(
              "flex items-center gap-3 overflow-hidden rounded-lg px-4 py-2.5 text-sm transition-colors",
              active
                ? "bg-black text-white"
                : "text-fg-soft hover:bg-white hover:text-foreground",
            )}>
            <n.Icon size={18} strokeWidth={1.8} aria-hidden className="shrink-0" />
            <span className={MENU_TEXT}>{n.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  const profileActive = isActivePath(pathname, "/admin/profile");
  const profileLink = (
    <Link
      href="/admin/profile"
      data-tip="Your profile"
      className={cn(
        "mb-2 flex items-center gap-3 overflow-hidden rounded-lg px-[7px] py-2.5 transition-colors",
        profileActive ? "bg-black text-white" : "hover:bg-white",
      )}>
      <span
        aria-hidden
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold uppercase",
          profileActive ? "bg-white text-black" : "bg-foreground text-background",
        )}>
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
          )}>
          {user?.email ?? "Edit your details"}
        </span>
      </span>
    </Link>
  );

  const themeText = theme === "dark" ? "Light mode" : "Dark mode";
  const ThemeIcon = theme === "dark" ? Sun : Moon;
  const themeButton = (
    <button
      type="button"
      data-tip={themeText}
      onClick={() => {
        toggleTheme();
        setTip(null);
      }}
      className="flex h-10 w-full items-center gap-3 overflow-hidden rounded-lg px-4 text-sm text-fg-soft transition-colors hover:bg-white hover:text-foreground">
      <ThemeIcon size={18} strokeWidth={1.8} aria-hidden className="shrink-0" />
      <span className={MENU_TEXT}>{themeText}</span>
    </button>
  );

  const signOut = () => {
    setLoggingOut(true);
    void api.logout().catch(() => null);
    clearAdminSession();
    setToken(null);
    setDrawerOpen(false);
    router.replace("/?auth=login");
  };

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
        className="group/menu z-30 hidden h-screen w-[260px] shrink-0 border-r border-line bg-white/70 backdrop-blur-2xl backdrop-saturate-150 transition-[width] duration-200 ease-out data-folded:w-[67px] motion-reduce:transition-none lg:sticky lg:top-0 lg:block">
        <div className="flex h-full flex-col overflow-hidden">
          <div className="flex h-16 shrink-0 items-center border-b border-line px-5">
            <Link
              href="/"
              data-tip="Open the shop"
              className="flex min-w-0 items-center gap-2 font-semibold tracking-tight">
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
          </div>
          <div
            onScroll={hideTip}
            className={cn("min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-4", folded && "no-scrollbar")}>
            {nav}
          </div>
          <div className="shrink-0 border-t border-line px-2 py-4 text-fg-muted">
            {profileLink}
            {themeButton}
            <button
              type="button"
              onClick={signOut}
              disabled={loggingOut}
              data-tip="Logout"
              className="flex h-10 w-full items-center gap-3 overflow-hidden rounded-lg px-4 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 disabled:cursor-wait disabled:opacity-70">
              <LogOut size={18} strokeWidth={1.8} aria-hidden className="shrink-0" />
              <span className={MENU_TEXT}>{loggingOut ? "Signing out..." : "Logout"}</span>
            </button>
          </div>
        </div>
        {/* On the edge, so it is in the same place folded or not. */}
        <button
          type="button"
          onClick={toggleFolded}
          aria-expanded={!folded}
          aria-label={folded ? "Open the menu" : "Fold the menu"}
          title={folded ? "Open the menu" : "Fold the menu"}
          className="absolute -right-3.5 top-16 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-white text-fg-soft shadow-sm transition-colors before:absolute before:-inset-2 hover:border-foreground hover:text-foreground">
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
            className="pointer-events-none absolute left-full ml-2 -translate-y-1/2 whitespace-nowrap rounded-sm bg-foreground px-3 py-1.5 text-xs font-medium text-background shadow-lg">
            {tip.text}
          </span>
        )}
      </aside>

      <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-line bg-white/70 px-4 backdrop-blur-2xl backdrop-saturate-150 lg:hidden">
        <Link
          href="/admin"
          className="flex min-w-0 items-center gap-2 font-semibold">
          <Image
            src="/brand/logo.png"
            alt=""
            width={24}
            height={24}
            className="h-6 w-6 object-contain dark:invert"
          />
          <span className="truncate">GK Shop Admin</span>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-bg-soft"
          aria-label="Open admin navigation">
          <Menu size={18} />
        </button>
      </header>

      {/* Always on the page, so it can slide out as well as in. While shut it is
          invisible and out of reach. Solid rather than glass: blurring what is
          behind a moving panel stutters on phones. */}
      <div
        inert={!drawerOpen}
        data-open={drawerOpen || undefined}
        className="group/drawer invisible fixed inset-0 z-[1000] transition-[visibility] duration-300 data-open:visible motion-reduce:transition-none lg:hidden">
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
          className="relative flex h-full min-h-0 w-[min(84vw,320px)] -translate-x-full flex-col bg-bg-soft transition-[translate] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-data-open/drawer:translate-x-0 group-data-open/drawer:shadow-2xl motion-reduce:transition-none">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-4">
            <Link
              href="/"
              className="flex items-center gap-2 font-semibold">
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
              aria-label="Close admin navigation">
              <X size={18} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto py-3">{nav}</div>
          <div className="shrink-0 border-t border-line p-4">
            {profileLink}
            <div className="mb-2">{themeButton}</div>
            <button
              type="button"
              onClick={signOut}
              disabled={loggingOut}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-line bg-white px-4 py-3 text-sm font-medium text-red-600 transition hover:border-red-200 hover:bg-red-50 disabled:cursor-wait disabled:opacity-70">
              <LogOut size={16} />
              {loggingOut ? "Signing out..." : "Logout"}
            </button>
          </div>
        </aside>
      </div>

      <main className="relative w-full min-w-0 max-w-full flex-1 overflow-x-clip bg-background px-4 py-5 sm:px-6 lg:px-10 lg:py-8 xl:px-12">
        <div className="mx-auto w-full min-w-0 max-w-[1440px]">{children}</div>
      </main>
    </div>
  );
}
