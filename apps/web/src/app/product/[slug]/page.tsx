import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { api } from "@/lib/api";
import { getEffectivePrice } from "@/lib/pricing";
import {
  absoluteUrl,
  createMetadata,
  productPath,
  searchDescription,
  searchTitle,
  SITE_NAME,
} from "@/lib/seo";
import type { Product } from "@/types/shared";
import { ProductPageClient, RelatedProductsSection } from "./ProductPageClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ProductPageProps = {
  params: Promise<{ slug: string }>;
};

/**
 * The product, read once for both the page and its title. Undefined when the
 * API did not answer: the browser then tries for itself, and Google is not
 * told that the product is gone.
 */
const loadProduct = cache(async (slug: string): Promise<Product | undefined> => {
  try {
    return (await api.getProduct(slug)).item;
  } catch (error) {
    if ((error as { status?: number }).status === 404) notFound();
    return undefined;
  }
});

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const item = await loadProduct(slug);
  if (!item) {
    return { title: "Product", alternates: { canonical: absoluteUrl(`/product/${slug}`) } };
  }

  return createMetadata({
    title: searchTitle(item.title),
    exactTitle: true,
    description: searchDescription(item.title, item.description),
    path: productPath(item.slug),
    keywords: [item.title, "buy online Bangladesh"],
    image: item.images[0] ?? "/brand/logo.png",
  });
}

async function RelatedProducts({ product }: { product: Product }) {
  const items = await api
    .listProducts({ category: product.category, limit: 5 })
    .then((result) => result.items)
    .catch(() => []);
  return (
    <RelatedProductsSection
      products={items.filter((item) => item._id !== product._id).slice(0, 4)}
    />
  );
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const item = await loadProduct(slug);
  if (!item) return <ProductPageClient />;

  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: item.title,
    image: item.images.map((image) => absoluteUrl(image)),
    // The whole text: Meta fills its catalog from this, not only previews.
    description: item.description?.replace(/\s+/g, " ").trim() || item.title,
    sku: item._id,
    brand: {
      "@type": "Brand",
      name: SITE_NAME,
    },
    offers: {
      "@type": "Offer",
      url: absoluteUrl(productPath(item.slug)),
      priceCurrency: "BDT",
      // Facebook and Google read this, so it must be what the shopper pays.
      price: getEffectivePrice(item),
      availability: "https://schema.org/InStock",
      itemCondition: "https://schema.org/NewCondition",
    },
  };

  return (
    <>
      <script
        id={`product-jsonld-${slug}`}
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          // A "</script>" in a description must not end the tag early.
          __html: JSON.stringify(productJsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <ProductPageClient initial={item}>
        <Suspense fallback={null}>
          <RelatedProducts product={item} />
        </Suspense>
      </ProductPageClient>
    </>
  );
}
