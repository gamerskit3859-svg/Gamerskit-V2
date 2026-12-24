import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { CategoryGlyph, CategoryIcon } from "@/components/CategoryIcon";
import { CategoryPicture } from "@/components/shop/CategoryPicker";
import type { CategoryItem } from "@/lib/api";

const LINK_CLASS =
  "shrink-0 rounded-md transition duration-200 hover:-translate-y-0.5 active:scale-95 animate-fade-up motion-reduce:animate-none";
const CIRCLE_CLASS = "h-15 w-15 md:h-20 md:w-20";

/** The shop's round category row, as a way in from the home page. */
export function HomeCategories({ categories }: { categories: CategoryItem[] }) {
  const topLevel = categories.filter((category) => !category.parentId);
  if (topLevel.length === 0) return null;

  return (
    <nav aria-label="Shop by category" className="border-b border-line">
      {/* w-max with auto margins centres a short row and lets a long one scroll. */}
      <div className="no-scrollbar overflow-x-auto px-3 py-4 md:py-6">
        <div className="mx-auto flex w-max gap-1 md:gap-5">
          <Link href="/shop" className={LINK_CLASS}>
            <CategoryPicture name="All">
              <span
                className={`flex items-center justify-center rounded-full bg-bg-soft ${CIRCLE_CLASS}`}
              >
                <CategoryGlyph Icon={LayoutGrid} />
              </span>
            </CategoryPicture>
          </Link>
          {topLevel.map((category, i) => (
            <Link
              key={category._id}
              href={`/shop?category=${encodeURIComponent(category.slug)}`}
              className={LINK_CLASS}
              // One after the other, the first eight or so that fit on screen.
              style={{ animationDelay: `${Math.min(i + 1, 8) * 45}ms` }}
            >
              <CategoryPicture name={category.name}>
                <CategoryIcon category={category} className={CIRCLE_CLASS} />
              </CategoryPicture>
            </Link>
          ))}
        </div>
      </div>
    </nav>
  );
}
