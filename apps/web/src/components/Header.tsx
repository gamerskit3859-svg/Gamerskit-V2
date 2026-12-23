"use client";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, ChevronDown, ShoppingBag, User } from "lucide-react";
import { BottomNav, hasBottomNav } from "@/components/BottomNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { api, type CategoryItem } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { COOKIE_SESSION, useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";

const AuthDrawer = dynamic(
  () => import("./AuthDrawer").then((mod) => mod.AuthDrawer),
  { ssr: false },
);

const NAV_LINKS = [
  { label: "Home", href: "/" },
  { label: "Shop", href: "/shop" },
  { label: "Track order", href: "/track" },
];

const NAVBAR_VISIBLE_EVENT = "GK Shop:navbar-visibility";
const ANNOUNCEMENT_BAR_HEIGHT = 40;
const NAVBAR_MOBILE_HEIGHT = 64;
const NAVBAR_DESKTOP_HEIGHT = 72;

type NavCategory = Pick<CategoryItem, "_id" | "name" | "slug" | "active"> & {
  subcategories?: NavCategory[];
};

function filterCategoryTree(items: NavCategory[]): NavCategory[] {
  return items
    .filter((item) => item.active !== false && item.slug)
    .map((item) => ({
      ...item,
      subcategories: item.subcategories
        ? filterCategoryTree(item.subcategories)
        : [],
    }));
}

function getAnnouncementTopOffset() {
  return ANNOUNCEMENT_BAR_HEIGHT;
}

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");
  const authParam = searchParams.get("auth");
  const count = useCart((s) => s.lines.reduce((n, l) => n + l.quantity, 0));
  const user = useAuth((s) => s.user);
  const setSession = useAuth((s) => s.setSession);
  const isAdminUser = user?.role === "admin" || user?.role === "staff";
  const accountHref = isAdminUser ? "/admin" : "/account";

  const [scrolled, setScrolled] = useState(false);
  const [navVisible, setNavVisible] = useState(true);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [pillStyle, setPillStyle] = useState({ left: 0, width: 0 });
  const [authDrawerOpen, setAuthDrawerOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<
    Record<string, boolean>
  >({});
  const [categories, setCategories] = useState<NavCategory[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesFailed, setCategoriesFailed] = useState(false);
  const [authDrawerTab, setAuthDrawerTab] = useState<"login" | "register">(
    "login",
  );

  const navRef = useRef<HTMLUListElement>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const lastScrollYRef = useRef(0);
  const tickingRef = useRef(false);
  const navVisibleRef = useRef(true);

  const publishNavState = useCallback((visible: boolean, topOffset: number) => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent(NAVBAR_VISIBLE_EVENT, {
        detail: {
          visible,
          topOffset,
          mobileHeight: NAVBAR_MOBILE_HEIGHT,
          desktopHeight: NAVBAR_DESKTOP_HEIGHT,
        },
      }),
    );
  }, []);

  const publishCurrentNavState = useCallback(
    (
      visible = navVisibleRef.current,
      topOffset = getAnnouncementTopOffset(),
    ) => {
      publishNavState(visible, topOffset);
    },
    [publishNavState],
  );

  const setNavbarVisible = useCallback(
    (visible: boolean, topOffset = getAnnouncementTopOffset()) => {
      publishNavState(visible, topOffset);
      if (navVisibleRef.current === visible) return;
      navVisibleRef.current = visible;
      setNavVisible(visible);
    },
    [publishNavState],
  );

  useEffect(() => {
    if (user) return;
    let cancelled = false;
    api
      .me()
      .then(({ user: currentUser }) => {
        if (!cancelled)
          setSession({ token: COOKIE_SESSION, user: currentUser });
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [setSession, user]);

  useEffect(() => {
    const update = () => {
      const currentY = Math.max(0, window.scrollY);
      const previousY = lastScrollYRef.current;
      const topOffset = getAnnouncementTopOffset();

      setScrolled(currentY > 20);

      if (currentY <= 10) {
        setNavbarVisible(true, topOffset);
      } else if (currentY < previousY) {
        setNavbarVisible(true, topOffset);
      } else if (currentY > previousY && currentY > 80) {
        setNavbarVisible(false, topOffset);
      } else {
        publishCurrentNavState(navVisibleRef.current, topOffset);
      }

      lastScrollYRef.current = currentY;
      tickingRef.current = false;
    };

    const onScroll = () => {
      if (tickingRef.current) return;
      tickingRef.current = true;
      window.requestAnimationFrame(update);
    };

    lastScrollYRef.current = Math.max(0, window.scrollY);
    publishCurrentNavState(true, getAnnouncementTopOffset());
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, [publishCurrentNavState, setNavbarVisible]);

  // Whether there is a page of ours to go back to, rather than, say, an ad.
  const lastPathRef = useRef(pathname);
  const movedRef = useRef(false);
  useEffect(() => {
    if (lastPathRef.current !== pathname) movedRef.current = true;
    lastPathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (authParam === "login" && !user) {
      const id = window.setTimeout(() => {
        setAuthDrawerTab("login");
        setAuthDrawerOpen(true);
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [authParam, user]);

  useEffect(() => {
    let cancelled = false;

    async function loadCategories() {
      setCategoriesLoading(true);
      setCategoriesFailed(false);

      try {
        const result = await api.listCategoriesFresh();
        if (!cancelled) {
          setCategories(filterCategoryTree(result.items));
        }
      } catch {
        if (!cancelled) {
          setCategories([]);
          setCategoriesFailed(true);
        }
      } finally {
        if (!cancelled) setCategoriesLoading(false);
      }
    }

    void loadCategories();

    return () => {
      cancelled = true;
    };
  }, []);

  function updatePill(index: number) {
    const el = itemRefs.current[index];
    const nav = navRef.current;
    if (!el || !nav) return;
    const navRect = nav.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    setPillStyle({ left: elRect.left - navRect.left, width: elRect.width });
  }

  function openAuth(tab: "login" | "register") {
    setAuthDrawerTab(tab);
    setAuthDrawerOpen(true);
  }

  function renderDesktopCategoryTree(items: NavCategory[], depth = 0) {
    return items.map((category) => {
      const children = category.subcategories || [];
      const hasChildren = children.length > 0;
      const expanded = expandedCategories[category._id] ?? depth === 0;

      return (
        <div key={category._id}>
          <div
            className="flex items-center gap-1"
            style={{ paddingLeft: depth * 14 }}>
            <Link
              href={`/shop?category=${encodeURIComponent(category.slug)}`}
              onClick={() => setCategoriesOpen(false)}
              className={cn(
                "min-w-0 flex-1 rounded-xl px-3 py-2 text-sm no-underline hover:bg-bg-soft",
                depth === 0
                  ? "font-semibold text-foreground"
                  : "font-medium text-fg-soft hover:text-foreground",
              )}>
              <span className="block truncate">{category.name}</span>
            </Link>
            {hasChildren && (
              <button
                type="button"
                onClick={() =>
                  setExpandedCategories((prev) => ({
                    ...prev,
                    [category._id]: !expanded,
                  }))
                }
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-soft hover:text-foreground"
                aria-label={`${expanded ? "Collapse" : "Expand"} ${category.name}`}
                aria-expanded={expanded}>
                <ChevronDown
                  size={14}
                  className={cn(
                    "transition-transform",
                    expanded && "rotate-180",
                  )}
                />
              </button>
            )}
          </div>
          {hasChildren && expanded && (
            <div className="mt-0.5">
              {renderDesktopCategoryTree(children, depth + 1)}
            </div>
          )}
        </div>
      );
    });
  }

  function goBack() {
    if (movedRef.current) router.back();
    else router.push("/shop");
  }

  if (pathname?.startsWith("/admin")) return null;
  const bottomNav = hasBottomNav(pathname);

  return (
    <>
      <nav
        className={cn(
          "lg-navbar",
          scrolled && "scrolled",
          !navVisible && "nav-hidden",
          pathname === "/" && "on-dark",
        )}
        aria-label="Primary">
        <div className="lg-inner pt-5 md:backdrop-blur-xl">
          <div className="flex items-center gap-2">
          {pathname.startsWith("/product/") && (
            <span className="md:hidden">
              <button type="button" onClick={goBack} className="lg-icon-btn" aria-label="Back">
                <ArrowLeft size={18} strokeWidth={1.8} />
              </button>
            </span>
          )}
          <Link href="/" className="lg-logo" aria-label="GK Shop home">
            <Image
              src="/brand/logo.png"
              alt=""
              width={26}
              height={26}
              priority
              className="h-[26px] w-[26px] object-contain"
            />
            <span className="text-sm font-semibold tracking-[-0.02em]">
              GK Shop
            </span>
          </Link>
          </div>

          <div className="hidden md:block">
            <ul
              className="lg-links"
              ref={navRef}
              onMouseLeave={() => setActiveIndex(null)}>
              <div
                className={cn("lg-pill", activeIndex !== null && "visible")}
                style={{ left: pillStyle.left, width: pillStyle.width }}
                aria-hidden
              />
              {NAV_LINKS.map((link, i) => (
                <li
                  key={link.label}
                  ref={(el) => {
                    itemRefs.current[i] = el;
                  }}
                  onMouseEnter={() => {
                    setActiveIndex(i);
                    updatePill(i);
                  }}>
                  <Link href={link.href}>{link.label}</Link>
                </li>
              ))}
              <li
                onMouseEnter={() => {
                  setActiveIndex(null);
                  setCategoriesOpen(true);
                }}
                onMouseLeave={() => setCategoriesOpen(false)}>
                <button
                  type="button"
                  className="lg-nav-trigger"
                  onClick={() => setCategoriesOpen((open) => !open)}
                  aria-expanded={categoriesOpen}>
                  Categories
                  <ChevronDown
                    size={14}
                    className={cn(
                      "transition-transform",
                      categoriesOpen && "rotate-180",
                    )}
                  />
                </button>
                <AnimatePresence>
                  {categoriesOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 8 }}
                      transition={{ duration: 0.16 }}
                      className="absolute left-1/2 top-full z-[70] mt-3 w-64 -translate-x-1/2 rounded-2xl border border-white/70 bg-white/95 p-2 shadow-[0_18px_60px_rgba(0,0,0,0.18)] backdrop-blur-xl">
                      {categoriesLoading ? (
                        <div className="space-y-2 p-2">
                          <div className="h-8 animate-pulse rounded-xl bg-gray-100" />
                          <div className="h-8 animate-pulse rounded-xl bg-gray-100" />
                          <div className="h-8 animate-pulse rounded-xl bg-gray-100" />
                        </div>
                      ) : categories.length === 0 ? (
                        <div className="rounded-xl px-3 py-4 text-center text-sm text-fg-soft">
                          {categoriesFailed
                            ? "Categories could not load."
                            : "No categories yet."}
                        </div>
                      ) : (
                        <div className="max-h-[360px] overflow-y-auto">
                          {renderDesktopCategoryTree(categories)}
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            </ul>
          </div>

          <div className="lg-actions">
            <ThemeToggle />

            <span className="hidden md:contents">
              {user ? (
                <Link
                  href={accountHref}
                  className="lg-icon-btn"
                  aria-label={isAdminUser ? "Admin dashboard" : "My account"}>
                  <User size={16} strokeWidth={1.8} />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuth("login")}
                  className="lg-icon-btn"
                  aria-label="Sign in">
                  <User size={14} strokeWidth={2} />
                </button>
              )}
            </span>

            <span className={bottomNav ? "hidden md:contents" : "contents"}>
              <Link href="/cart" data-bag className="lg-icon-btn" aria-label="Bag">
                <ShoppingBag size={16} strokeWidth={1.8} />
                {count > 0 && <span className="lg-cart-badge">{count}</span>}
              </Link>
            </span>
          </div>
        </div>
      </nav>

      {bottomNav && (
        <BottomNav accountHref={user ? accountHref : null} onSignIn={() => openAuth("login")} />
      )}

      {pathname !== "/" && <div className="h-[72px] md:h-[76px]" aria-hidden />}

      <AuthDrawer
        key={authDrawerOpen ? authDrawerTab : "closed"}
        isOpen={authDrawerOpen}
        onClose={() => setAuthDrawerOpen(false)}
        initialTab={authDrawerTab}
        nextParam={nextParam}
      />
    </>
  );
}
