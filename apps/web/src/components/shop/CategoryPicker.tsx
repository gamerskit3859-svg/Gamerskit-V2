"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { animate } from "framer-motion";
import { LayoutGrid } from "lucide-react";
import { CategoryGlyph, CategoryIcon } from "@/components/CategoryIcon";
import type { CategoryItem } from "@/lib/api";
import { cn } from "@/lib/cn";

export interface CategoryPickerProps {
  categories: CategoryItem[];
  /** The chosen category and its parents, outermost first; empty for "All". */
  path: CategoryItem[];
  hrefFor: (slug: string) => string;
  onPick: (slug: string) => void;
  /** The shopper is about to pick this one: a good moment to fetch it. */
  onIntent: (slug: string) => void;
}

const NAVBAR_VISIBLE_EVENT = "GK Shop:navbar-visibility";
const ANNOUNCEMENT_BAR_HEIGHT = 40;

/** Where the site header currently ends; it slides away while scrolling down. */
export function useHeaderBottom(): number {
  const [bottom, setBottom] = useState(ANNOUNCEMENT_BAR_HEIGHT + 64);

  useEffect(() => {
    let nav = { visible: true, mobileHeight: 64, desktopHeight: 72 };
    const sync = () => {
      const height = window.innerWidth < 768 ? nav.mobileHeight : nav.desktopHeight;
      setBottom(ANNOUNCEMENT_BAR_HEIGHT + (nav.visible ? height : 0));
    };
    const onNavbar = (event: Event) => {
      nav = { ...nav, ...(event as CustomEvent<Partial<typeof nav>>).detail };
      sync();
    };
    window.addEventListener(NAVBAR_VISIBLE_EVENT, onNavbar);
    window.addEventListener("resize", sync);
    sync();
    return () => {
      window.removeEventListener(NAVBAR_VISIBLE_EVENT, onNavbar);
      window.removeEventListener("resize", sync);
    };
  }, []);

  return bottom;
}

/**
 * A real link (it can be opened in a new tab, copied, crawled) that switches
 * the listing in place instead of asking the server for a new page.
 */
function CategoryLink({
  slug,
  current,
  className,
  children,
  hrefFor,
  onPick,
  onIntent,
}: Pick<CategoryPickerProps, "hrefFor" | "onPick" | "onIntent"> & {
  slug: string;
  current: boolean;
  className: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={hrefFor(slug)}
      prefetch={false}
      aria-current={current ? "page" : undefined}
      onNavigate={(event) => {
        event.preventDefault();
        onPick(slug);
      }}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") onIntent(slug);
      }}
      onPointerDown={() => onIntent(slug)}
      className={className}
    >
      {children}
    </Link>
  );
}

/** A sideways-scrolling row that keeps its current item in view, centred. */
function ScrollRow({
  activeKey,
  className,
  children,
}: {
  activeKey: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const settled = useRef(false);

  useEffect(() => {
    const row = ref.current;
    const active = row?.querySelector<HTMLElement>("[data-active=true]");
    if (!row || !active) return;
    const still = !settled.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    settled.current = true;
    const left = Math.min(
      Math.max(0, active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2),
      row.scrollWidth - row.clientWidth,
    );
    if (still) {
      row.scrollLeft = left;
      return;
    }
    // Stepped by hand: browsers drop a native smooth scroll when the page
    // changes under it, which is exactly when this runs.
    const motion = animate(row.scrollLeft, left, {
      duration: 0.3,
      ease: "easeOut",
      onUpdate: (x) => {
        row.scrollLeft = x;
      },
    });
    return () => motion.stop();
  }, [activeKey]);

  return (
    <div
      ref={ref}
      className={cn(
        "no-scrollbar relative flex overflow-x-auto px-[var(--row-inset,20px)] [mask-image:linear-gradient(to_right,transparent,black_12px,black_calc(100%-28px),transparent)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A round category picture with its name below, ringed when it is chosen. */
export function CategoryPicture({
  name,
  active = false,
  children,
}: {
  name: string;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <span className="flex w-[76px] flex-col items-center gap-1.5 text-center md:w-24">
      <span
        className={cn(
          "rounded-full border-2 p-0.5 transition-colors duration-200",
          active ? "border-foreground" : "border-transparent",
        )}
      >
        {children}
      </span>
      <span
        className={cn(
          "line-clamp-2 w-full text-xs leading-[1.25] md:text-sm",
          active ? "font-semibold text-foreground" : "text-fg-soft",
        )}
      >
        {name}
      </span>
    </span>
  );
}

/**
 * Phones and tablets: main categories as round pictures, then the chosen one's
 * subcategories. Part of the page, so it scrolls away with the search row.
 */
export function CategoryRail({ categories, path, ...link }: CategoryPickerProps) {
  const parent = path[0];
  const current = path.at(-1);
  const children = parent?.subcategories ?? [];

  const picture = (slug: string, name: string, image: ReactNode) => {
    const active = slug === (parent?.slug ?? "");
    return (
      <span key={slug} data-active={active} className="shrink-0">
        <CategoryLink
          {...link}
          slug={slug}
          current={active && current === parent}
          className="block"
        >
          <CategoryPicture name={name} active={active}>
            {image}
          </CategoryPicture>
        </CategoryLink>
      </span>
    );
  };

  return (
    <nav aria-label="Categories" className="border-b border-line lg:hidden">
      <ScrollRow activeKey={parent?.slug ?? ""} className="gap-1 pb-2 pt-3 [--row-inset:12px]">
        {picture(
          "",
          "All",
          <span className="flex h-15 w-15 items-center justify-center rounded-full bg-bg-soft">
            <CategoryGlyph Icon={LayoutGrid} />
          </span>,
        )}
        {categories.map((category) =>
          picture(
            category.slug,
            category.name,
            <CategoryIcon category={category} className="h-15 w-15" />,
          ),
        )}
      </ScrollRow>

      {parent && children.length > 0 && (
        <ScrollRow key={parent.slug} activeKey={current?.slug ?? ""} className="gap-6">
          {[{ ...parent, name: "All" }, ...children].map((category) => {
            // A deeper category than this row shows still marks its branch.
            const active =
              category.slug === parent.slug ? path.length === 1 : category.slug === path[1]?.slug;
            return (
              <span key={category.slug} data-active={active} className="shrink-0">
                <CategoryLink
                  {...link}
                  slug={category.slug}
                  current={active}
                  className={cn(
                    "flex h-11 items-center gap-1.5 whitespace-nowrap border-b-2 text-sm transition-colors duration-200",
                    active
                      ? "border-foreground font-semibold text-foreground"
                      : "border-transparent text-fg-soft",
                  )}
                >
                  {category.name}
                  <span className="text-xs font-normal tabular-nums text-fg-muted">
                    {category.productCount}
                  </span>
                </CategoryLink>
              </span>
            );
          })}
        </ScrollRow>
      )}
    </nav>
  );
}

/** Desktop: every category at once; the chosen one opens its subcategories. */
export function CategoryList({
  categories,
  path,
  total,
  ...link
}: CategoryPickerProps & { total: number }) {
  const current = path.at(-1)?.slug ?? "";
  const all = { slug: "", name: "All products", productCount: total, subcategories: [] };

  const rows = (
    items: Array<Pick<CategoryItem, "slug" | "name" | "productCount" | "subcategories">>,
    depth = 0,
  ): ReactNode =>
    items.map((category) => {
      const active = category.slug === current;
      const open = path.some((step) => step.slug === category.slug);
      const children = category.subcategories ?? [];
      return (
        <li key={category.slug}>
          <CategoryLink
            {...link}
            slug={category.slug}
            current={active}
            className={cn(
              "flex min-h-10 items-center justify-between gap-3 rounded-sm px-3 py-2 text-sm transition-colors duration-150",
              active
                ? "bg-foreground font-medium text-background"
                : cn(
                    "hover:bg-bg-soft",
                    open || depth === 0 ? "text-foreground" : "text-fg-soft hover:text-foreground",
                    open && "font-medium",
                  ),
            )}
          >
            <span className="min-w-0 truncate">{category.name}</span>
            <span className={cn("text-xs tabular-nums", active ? "opacity-70" : "text-fg-muted")}>
              {category.productCount}
            </span>
          </CategoryLink>
          {open && children.length > 0 && (
            <ul className="my-1 ml-3 space-y-0.5 border-l border-line pl-2">
              {rows(children, depth + 1)}
            </ul>
          )}
        </li>
      );
    });

  return (
    <nav aria-label="Categories">
      <ul className="space-y-0.5">{rows([all, ...categories])}</ul>
    </nav>
  );
}
