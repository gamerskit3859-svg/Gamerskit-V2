import { api } from "@/lib/api";
import { Hero } from "@/components/Hero";
import { HomeCategories } from "@/components/HomeCategories";
import { CategoryTiles } from "@/components/CategoryTiles";
import { Marquee } from "@/components/Marquee";
import { SectionHeader } from "@/components/SectionHeader";
import { ProductGrid } from "@/components/ProductGrid";
import { ProductTicker } from "@/components/ProductTicker";
import { OfferBanner } from "@/components/OfferBanner";
import { PopupBanner } from "@/components/PopupBanner";
import { StorySection } from "@/components/StorySection";
import { CustomerReviews } from "@/components/CustomerReviews";
import { Section, Card } from "@/components/ui";
import { createMetadata } from "@/lib/seo";
import type { HomeMedia, OfferPosition } from "@/lib/api";

type Product = Awaited<ReturnType<typeof api.listProducts>>["items"][number];
type Category = Awaited<ReturnType<typeof api.listCategories>>["items"][number];
type HeroImage = Awaited<ReturnType<typeof api.getHeroImages>>["items"][number];

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata = createMetadata({
  title: "GK Shop | RC car and gadget store in Bangladesh",
  description:
    "Shop RC drift cars, F1 jerseys, e-sports apparel, gaming gear, and accessories in Bangladesh with cash on delivery and 7-day exchange.",
  path: "/",
  keywords: ["RC drift car", "F1 jersey", "gaming gear Bangladesh"],
});

export default async function Home() {
  let featured: Product[] = [];
  let bestSellers: Product[] = [];
  let newArrivals: Product[] = [];
  let categories: Category[] = [];
  let heroImages: HeroImage[] = [];
  let media: HomeMedia | null = null;

  const [
    featuredResult,
    bestSellerResult,
    newArrivalResult,
    categoryResult,
    heroResult,
    mediaResult,
  ] = await Promise.allSettled([
      api.listProductsFresh({ isFeatured: true, limit: 12 }),
      api.listProductsFresh({ isBestSelling: true, limit: 8 }),
      api.listProductsFresh({ isNewArrival: true, limit: 8 }),
      api.listCategoriesFresh(),
      api.getHeroImages(),
      api.getHomeMedia(),
    ]);

  if (featuredResult.status === "fulfilled") featured = featuredResult.value.items;
  if (bestSellerResult.status === "fulfilled") bestSellers = bestSellerResult.value.items;
  if (newArrivalResult.status === "fulfilled") newArrivals = newArrivalResult.value.items;
  if (categoryResult.status === "fulfilled") categories = categoryResult.value.items;
  if (heroResult.status === "fulfilled") heroImages = heroResult.value.items;
  if (mediaResult.status === "fulfilled") media = mediaResult.value;

  if (
    process.env.NODE_ENV !== "production" &&
    [
      featuredResult,
      bestSellerResult,
      newArrivalResult,
      categoryResult,
      heroResult,
      mediaResult,
    ].some((result) => result.status === "rejected")
  ) {
    console.warn(
      `Home data loaded with missing API data. Check that NEXT_PUBLIC_API_URL is reachable (${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"}).`,
    );
  }

  const offerAt = (position: OfferPosition) =>
    media?.offerPosition === position &&
    media.offers.length > 0 && (
      <Section spacing="stacked">
        <OfferBanner offers={media.offers} />
      </Section>
    );

  return (
    <main>
      <Hero initialImages={heroImages} />
      <HomeCategories categories={categories} />
      <Marquee />
      {offerAt("after-categories")}

      <Section spacing="stacked">
        <SectionHeader
          eyebrow="This week"
          title="Featured."
          linkHref="/shop"
          linkLabel="All products"
        />
        {featured.length > 0 ? (
          <ProductTicker products={featured} />
        ) : (
          <EmptyState />
        )}
      </Section>

      {offerAt("after-featured")}
      <CategoryTiles initialCategories={categories} />
      {offerAt("after-tiles")}

      {newArrivals.length > 0 && (
        <Section spacing="stacked" className="border-t border-line">
          <SectionHeader eyebrow="Fresh drop" title="New arrivals." />
          <ProductGrid products={newArrivals} />
        </Section>
      )}
      {offerAt("after-new-arrivals")}

      <Section spacing="stacked" className="border-t border-line">
        <SectionHeader eyebrow="Most loved" title="Best sellers." />
        {bestSellers.length > 0 ? (
          <ProductGrid products={bestSellers} />
        ) : (
          <EmptyState />
        )}
      </Section>
      {offerAt("after-best-sellers")}
      <CustomerReviews />
      <StorySection />
      {media?.popup && <PopupBanner popup={media.popup} />}
    </main>
  );
}

function EmptyState() {
  return (
    <Card
      tone="soft"
      padding="lg"
      className="text-center border-dashed text-fg-soft">
      <p>No products yet.</p>
    </Card>
  );
}
