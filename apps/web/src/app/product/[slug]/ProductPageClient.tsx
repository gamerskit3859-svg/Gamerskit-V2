"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Minus, Plus, Ruler, Truck, X } from "lucide-react";
import { api } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { cn } from "@/lib/cn";
import { trackAddToCart, trackViewContent } from "@/lib/fb-pixel";
import { flyToBag } from "@/lib/fly-to-bag";
import { formatBDT } from "@/lib/format";
import {
  getEffectivePrice,
  getOptionEffectivePrice,
  type PricedProduct,
} from "@/lib/pricing";
import type {
  Product,
  ProductVariant,
  ProductVariantOption,
} from "@/types/shared";
import { Button, Card, Section } from "@/components/ui";
import { AnimatedPrice } from "@/components/AnimatedPrice";
import { SectionHeader } from "@/components/SectionHeader";
import { ProductGrid } from "@/components/ProductGrid";
import { ProductAddOns, useProductAddOns } from "@/components/AddOns";
import { DELIVERY_FEE_RANGE } from "@/lib/delivery";
import {
  defaultSelection,
  groupHasOwnPrices,
  groupLabel,
  optionLabel,
  parseSizeOption,
  priceSelection,
  swatchKind,
  variantGroups,
} from "@/lib/variant-display";

// ─── Constants ────────────────────────────────────────────────────────────────

const GALLERY_AUTOPLAY_MS = 5_000;

/** Characters visible before "See more" appears */
const DESC_LIMIT = 160;

function productFeatures(product: Product): Array<{ label: string; href?: string }> {
  return [
    {
      label: product.freeDelivery
        ? "Free delivery in BD"
        : `Delivery ৳${DELIVERY_FEE_RANGE.min}–${DELIVERY_FEE_RANGE.max}`,
    },
    { label: "Cash on delivery" },
    { label: "7-day exchange", href: "/returns" },
    { label: "WhatsApp support" },
  ];
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function ProductPageClient() {
  const { slug } = useParams<{ slug: string }>();

  const [product, setProduct] = useState<Product | null>(null);
  const [related, setRelated] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadProduct() {
      setLoading(true);
      setError(null);

      try {
        const { item } = await api.getProduct(slug);
        if (cancelled) return;
        setProduct(item);

        try {
          const all = await api.listProducts({ category: item.category });
          if (!cancelled) {
            setRelated(all.items.filter((p) => p._id !== item._id).slice(0, 4));
          }
        } catch {
          if (!cancelled) setRelated([]);
        }
      } catch {
        if (!cancelled) {
          setProduct(null);
          setRelated([]);
          setError("Product not found.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadProduct();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // ── Loading skeleton ──
  if (loading) {
    return (
      <ProductShell>
        <div className="grid animate-pulse items-start gap-6 sm:gap-10 lg:grid-cols-2 lg:gap-16">
          <div className="-mx-4 aspect-square bg-bg-soft sm:mx-0 sm:rounded-[2rem]" />
          <div className="space-y-4 sm:space-y-5">
            <div className="h-8 rounded bg-bg-soft sm:h-12" />
            <div className="h-7 w-36 rounded bg-bg-soft sm:h-8 sm:w-40" />
            <div className="h-28 rounded bg-bg-soft sm:h-32" />
          </div>
        </div>
      </ProductShell>
    );
  }

  // ── Error / not found ──
  if (error || !product) {
    return (
      <ProductShell>
        <Card tone="soft" padding="lg" className="text-center">
          <h1 className="heading text-xl sm:text-2xl">
            Product not found.
          </h1>
          <p className="mt-2 text-sm text-fg-soft">
            This product may be unavailable or moved.
          </p>
        </Card>
      </ProductShell>
    );
  }

  return (
    <ProductShell>
      <ProductDetail key={product._id} product={product} />
      <RelatedProductsSection products={related} />
    </ProductShell>
  );
}

// ─── Shell ────────────────────────────────────────────────────────────────────

function ProductShell({ children }: { children: ReactNode }) {
  return (
    <article className="mx-auto w-full max-w-[1280px] px-4 pb-8 pt-2 sm:px-6 sm:py-12 md:py-16 lg:px-8">
      {children}
    </article>
  );
}

// ─── Variant selection ────────────────────────────────────────────────────────

function useVariantSelection(product: Product) {
  const groups = useMemo(() => variantGroups(product), [product]);
  const [selected, setSelected] = useState(() => defaultSelection(product));

  return {
    groups,
    hasVariants: groups.length > 0,
    selected,
    select: (groupName: string, value: string) =>
      setSelected((prev) => ({ ...prev, [groupName]: value })),
    ready: groups.every((group) => Boolean(selected[group.name])),
    summary: groups
      .filter((group) => selected[group.name])
      .map((group) => optionLabel(group, selected[group.name]))
      .join(" · "),
    ...priceSelection(product, selected),
  };
}

// ─── Product detail ───────────────────────────────────────────────────────────

function ProductDetail({ product }: { product: Product }) {
  const router = useRouter();
  const add = useCart((s) => s.add);
  const selection = useVariantSelection(product);
  const addOns = useProductAddOns(product._id);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const [sizeChartOpen, setSizeChartOpen] = useState(false);
  const galleryRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null); // the Add / Buy buttons row
  const showBar = useOutOfView(actionsRef);

  // Fire pixel view event once per product
  useEffect(() => {
    trackViewContent({ ...product, price: getEffectivePrice(product) });
  }, [product]);

  // Reserve room below the page for the mobile buy bar and lift floating
  // widgets (contact button) above it while it is showing. See globals.css.
  useEffect(() => {
    document.body.dataset.buyBar = showBar ? "shown" : "hidden";
  }, [showBar]);
  useEffect(
    () => () => {
      delete document.body.dataset.buyBar;
    },
    [],
  );

  const canAddToCart = selection.ready && qty > 0;

  function addToCart() {
    add(product, qty, {
      selectedVariants: selection.hasVariants ? selection.selected : undefined,
      unitPrice: selection.unitPrice,
      variantSku: selection.sku || undefined,
    });
    trackAddToCart(
      {
        ...product,
        price: selection.unitPrice,
        sku: selection.sku || product._id,
      },
      qty,
    );
    addOns.addTickedToBag();
  }

  function handleAdd(e: MouseEvent<HTMLButtonElement>) {
    if (!canAddToCart) return;
    addToCart();
    flyToBag(e.currentTarget, galleryRef.current);
    setAdded(true);
    window.setTimeout(() => setAdded(false), 2_000);
  }

  function handleBuy() {
    if (!canAddToCart) return;
    addToCart();
    router.push("/checkout");
  }

  return (
    <>
      <div className="grid items-start gap-6 sm:gap-10 lg:grid-cols-2 lg:gap-16">
        {/* min-w-0: the photo strip must not widen its grid column */}
        <div ref={galleryRef} className="min-w-0">
          <ProductImageGallery
            images={product.images}
            alt={product.title}
            activeImage={selection.image}
          />
        </div>

        <div className="flex flex-col gap-5 sm:gap-6">
          <ProductHeading
            product={product}
            price={selection.unitPrice}
            comparePrice={selection.comparePrice}
          />

          {selection.hasVariants && (
            <div className="flex flex-col gap-5">
              {selection.groups.map((group) => (
                <VariantGroupPicker
                  key={group.name}
                  group={group}
                  value={selection.selected[group.name]}
                  pricing={product}
                  onSelect={(value) => selection.select(group.name, value)}
                />
              ))}
            </div>
          )}

          {product.sizeChartUrl && (
            <button
              type="button"
              onClick={() => setSizeChartOpen(true)}
              className="flex items-center gap-1.5 self-start text-xs font-medium text-fg-muted underline-offset-2 hover:text-foreground hover:underline">
              <Ruler size={13} />
              Size chart
            </button>
          )}

          <ProductAddOns {...addOns} />

          {/* Inline actions: the mobile bar shows while the buttons are off screen */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <QuantityStepper
                qty={qty}
                onChange={(next) => setQty(Math.max(1, next))}
              />
              <AnimatePresence>
                {added && (
                  <motion.span
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0 }}
                    className="rounded-full border border-green-100 bg-green-50 px-3 py-1 text-xs font-medium text-green-600">
                    Added to bag
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
            <div ref={actionsRef} className="grid grid-cols-2 gap-2 sm:gap-3">
              <Button
                variant="secondary"
                onClick={handleAdd}
                disabled={!canAddToCart}>
                {added ? (
                  <>
                    <Check size={16} strokeWidth={2.6} className="animate-pop text-emerald-600 motion-reduce:animate-none" />
                    Added
                  </>
                ) : (
                  "Add to bag"
                )}
              </Button>
              <Button onClick={handleBuy} disabled={!canAddToCart}>
                Buy now
              </Button>
            </div>
          </div>

          <ProductDescription description={product.description ?? ""} />

          <ul className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line pt-4 text-xs text-fg-soft sm:gap-x-6 sm:gap-y-3 sm:pt-5 sm:text-sm">
            {productFeatures(product).map(({ label, href }) => (
              <li key={label} className="flex items-center gap-1.5">
                <span aria-hidden>–</span>
                {href ? (
                  <Link href={href} className="underline underline-offset-4 hover:text-foreground">
                    {label}
                  </Link>
                ) : (
                  label
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <MobileBuyBar
        visible={showBar}
        total={selection.unitPrice * qty + addOns.total}
        detail={[
          selection.summary,
          qty > 1 ? `× ${qty}` : "",
          addOns.count > 0 ? `+ ${addOns.count} add-on${addOns.count > 1 ? "s" : ""}` : "",
        ]
          .filter(Boolean)
          .join(" ")}
        canBuy={canAddToCart}
        onBuy={handleBuy}
      />

      {sizeChartOpen &&
        product.sizeChartUrl &&
        createPortal(
          <div
            className="fixed inset-0 z-[999] flex items-center justify-center bg-scrim/70 p-4 backdrop-blur-sm"
            onClick={() => setSizeChartOpen(false)}>
            <div
              className="relative max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setSizeChartOpen(false)}
                className="absolute right-3 top-3 z-10 rounded-full bg-white/90 p-1.5 shadow hover:bg-white"
                aria-label="Close size chart">
                <X size={18} />
              </button>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={product.sizeChartUrl}
                alt="Size chart"
                className="w-full rounded-2xl object-contain"
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** True once the element has been measured and is less than half on screen. */
function useOutOfView(ref: RefObject<HTMLElement | null>) {
  const [outOfView, setOutOfView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setOutOfView(entry.intersectionRatio < 0.5),
      { threshold: [0, 0.5, 1] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return outOfView;
}

// ─── Image Gallery ────────────────────────────────────────────────────────────

interface GalleryProps {
  images: string[];
  alt: string;
  /** Jump to this image when it changes (e.g. a swatch with a photo). */
  activeImage?: string;
}

function ProductImageGallery({ images, alt, activeImage }: GalleryProps) {
  const [index, setIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  // Autoplay stops for good once the shopper picks an image themselves.
  const [userChose, setUserChose] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Follow swatch photos. State moves during render; the effect below does the
  // scrolling. Neither fires on first render: the page opens on image 1.
  const [followedImage, setFollowedImage] = useState(activeImage);
  if (activeImage !== followedImage) {
    setFollowedImage(activeImage);
    const target = activeImage ? images.indexOf(activeImage) : -1;
    if (target >= 0) {
      setIndex(target);
      setUserChose(true);
    }
  }
  const scrolledFor = useRef(activeImage);
  useEffect(() => {
    if (activeImage === scrolledFor.current) return;
    scrolledFor.current = activeImage;
    const target = activeImage ? images.indexOf(activeImage) : -1;
    const container = scrollRef.current;
    if (target < 0 || !container) return;
    container.scrollTo({
      left: target * container.offsetWidth,
      behavior: "smooth",
    });
  }, [activeImage, images]);

  const scrollTo = useCallback((nextIndex: number) => {
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTo({
      left: nextIndex * container.offsetWidth,
      behavior: "smooth",
    });
    setIndex(nextIndex);
  }, []);

  const choose = useCallback(
    (nextIndex: number) => {
      setUserChose(true);
      scrollTo(nextIndex);
    },
    [scrollTo],
  );

  // Autoplay
  useEffect(() => {
    if (images.length <= 1 || isPaused || userChose) return;
    const timer = window.setInterval(
      () => scrollTo((index + 1) % images.length),
      GALLERY_AUTOPLAY_MS,
    );
    return () => window.clearInterval(timer);
  }, [images.length, index, isPaused, userChose, scrollTo]);

  function handleScroll() {
    const container = scrollRef.current;
    if (!container) return;
    const nextIndex = Math.round(container.scrollLeft / container.offsetWidth);
    if (nextIndex !== index) setIndex(nextIndex);
  }

  if (!images.length) {
    return (
      <div className="-mx-4 flex aspect-square items-center justify-center bg-bg-soft text-sm text-fg-muted sm:mx-0 sm:rounded-[2rem]">
        No images available
      </div>
    );
  }

  const prevIndex = index === 0 ? images.length - 1 : index - 1;
  const nextIndex = (index + 1) % images.length;
  const autoplaying = images.length > 1 && !isPaused && !userChose;

  return (
    <div
      className="-mx-4 flex flex-col gap-3 sm:mx-0 sm:gap-4"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={() => setUserChose(true)}>
      {/* Main image: edge to edge on phones */}
      <div className="group relative aspect-square w-full overflow-hidden bg-bg-soft sm:rounded-[2rem] sm:border sm:border-line">
        {/* Autoplay progress bar */}
        {autoplaying && (
          <div className="pointer-events-none absolute left-0 top-0 z-20 h-1 w-full overflow-hidden">
            <motion.div
              key={index}
              initial={{ x: "-100%" }}
              animate={{ x: "0%" }}
              transition={{
                duration: GALLERY_AUTOPLAY_MS / 1000,
                ease: "linear",
              }}
              className="h-full bg-black/10"
            />
          </div>
        )}

        {/* Scroll container */}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex h-full w-full snap-x snap-mandatory overflow-x-auto"
          style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}>
          {images.map((src, i) => (
            <div
              key={`${src}-${i}`}
              className="relative h-full w-full flex-shrink-0 snap-center">
              <Image
                src={src}
                alt={`${alt} – image ${i + 1}`}
                fill
                priority={i === 0}
                className="object-cover"
                sizes="(max-width: 768px) 100vw, 50vw"
              />
            </div>
          ))}
        </div>

        {images.length > 1 && (
          <>
            {/* Prev / next arrows – visible on hover, desktop only */}
            <GalleryArrow direction="left" onClick={() => choose(prevIndex)} />
            <GalleryArrow direction="right" onClick={() => choose(nextIndex)} />

            {/* Phones: a counter instead of dots and thumbnails */}
            <span
              aria-live="polite"
              className="absolute bottom-3 right-3 rounded-full bg-white/85 px-2.5 py-1 text-xs font-medium text-neutral-900 backdrop-blur sm:hidden">
              {index + 1} / {images.length}
            </span>

            {/* Dot indicators */}
            <div className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 gap-2 sm:flex">
              {images.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => choose(i)}
                  aria-label={`Show image ${i + 1}`}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === index ? "w-8 bg-black" : "w-1.5 bg-black/20"
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Thumbnail strip – tablet and up */}
      {images.length > 1 && (
        <div className="no-scrollbar hidden gap-2 overflow-x-auto pb-1 sm:flex">
          {images.map((src, i) => (
            <button
              key={`thumb-${i}`}
              type="button"
              onClick={() => choose(i)}
              aria-label={`Select image ${i + 1}`}
              className={`relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-md border-2 transition-all ${
                i === index
                  ? "scale-95 border-black"
                  : "border-transparent opacity-50 hover:opacity-75"
              }`}>
              <Image
                src={src}
                alt=""
                fill
                className="object-cover"
                sizes="80px"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Arrow button extracted to keep gallery JSX clean
function GalleryArrow({
  direction,
  onClick,
}: {
  direction: "left" | "right";
  onClick: () => void;
}) {
  const isLeft = direction === "left";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={isLeft ? "Previous image" : "Next image"}
      className={`absolute top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/80 opacity-0 shadow-sm backdrop-blur transition-opacity hover:bg-white group-hover:opacity-100 md:flex ${
        isLeft ? "left-4" : "right-4"
      }`}>
      {isLeft ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
    </button>
  );
}

// ─── Heading: title, price, delivery ──────────────────────────────────────────

function ProductHeading({
  product,
  price,
  comparePrice,
}: {
  product: Product;
  price: number;
  comparePrice?: number;
}) {
  const discountPct = comparePrice
    ? Math.round((1 - price / comparePrice) * 100)
    : 0;

  return (
    <div className="flex flex-col gap-2.5 sm:gap-4">
      <h1 className="heading text-xl leading-tight sm:text-3xl md:text-4xl">
        {product.title}
      </h1>

      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <AnimatedPrice value={price} className="text-2xl font-semibold sm:text-3xl" />
        {comparePrice && (
          <span className="text-base text-fg-muted line-through sm:text-lg">
            {formatBDT(comparePrice)}
          </span>
        )}
        {discountPct > 0 && (
          <span className="self-center rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700">
            −{discountPct}%
          </span>
        )}
      </div>

      {product.freeDelivery && (
        <span className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-emerald-700">
          <Truck size={15} /> Free delivery on your whole order
        </span>
      )}
    </div>
  );
}

// ─── Variant swatches ─────────────────────────────────────────────────────────

/** An option's price on its swatch, with the regular price struck through. */
function OptionPrice({ price, regular }: { price: number; regular: number }) {
  return (
    <>
      <span className="font-medium text-foreground">{formatBDT(price)}</span>
      {price < regular && (
        <>
          {" "}
          <s className="text-fg-muted">{formatBDT(regular)}</s>
        </>
      )}
    </>
  );
}

function VariantGroupPicker({
  group,
  value,
  pricing,
  onSelect,
}: {
  group: ProductVariant;
  value: string | undefined;
  /** The product's price and discount price, to price each option. */
  pricing: PricedProduct;
  onSelect: (value: string) => void;
}) {
  const kind = swatchKind(group);
  const showPrices = groupHasOwnPrices(group);
  const optionPrice = (option: ProductVariantOption) => (
    <OptionPrice
      price={
        typeof option.price === "number"
          ? getOptionEffectivePrice(pricing, option.price)
          : getEffectivePrice(pricing)
      }
      regular={option.price ?? pricing.price}
    />
  );

  return (
    <div>
      <p className="mb-2.5 text-sm text-fg-soft">
        {groupLabel(group)}:{" "}
        <span className="font-semibold text-foreground">
          {value ? optionLabel(group, value) : ""}
        </span>
      </p>
      <div
        role="radiogroup"
        aria-label={groupLabel(group)}
        className={cn(
          kind === "tile"
            ? "grid grid-cols-2 gap-2 sm:grid-cols-3"
            : "flex flex-wrap gap-2",
        )}>
        {group.options.map((option) => {
          const active = option.value === value;
          const common = {
            type: "button" as const,
            role: "radio",
            "aria-checked": active,
            onClick: () => onSelect(option.value),
          };
          const ring = active
            ? "border-foreground ring-1 ring-foreground"
            : "border-line hover:border-line-strong";

          if (kind === "image" && option.image) {
            return (
              <button
                key={option.value}
                {...common}
                className="flex w-[76px] flex-col items-center gap-1.5 text-center">
                <span
                  className={cn(
                    "relative block h-[76px] w-[76px] overflow-hidden rounded-sm border bg-bg-soft transition active:scale-95",
                    ring,
                  )}>
                  <Image
                    src={option.image}
                    alt=""
                    fill
                    className="object-cover"
                    sizes="76px"
                  />
                </span>
                <span className="line-clamp-2 text-xs leading-tight">
                  {option.value}
                </span>
                {showPrices && (
                  <span className="text-xs text-fg-muted">
                    {optionPrice(option)}
                  </span>
                )}
              </button>
            );
          }

          if (kind === "size" || kind === "size-detail") {
            return (
              <button
                key={option.value}
                {...common}
                aria-label={kind === "size-detail" ? option.value : undefined}
                className={cn(
                  "flex h-11 min-w-12 items-center justify-center rounded-sm border px-3 text-sm font-semibold uppercase transition active:scale-95",
                  ring,
                  active ? "bg-foreground text-background" : "",
                )}>
                {optionLabel(group, option.value)}
              </button>
            );
          }

          // "tile", and image groups' options that have no photo of their own
          return (
            <button
              key={option.value}
              {...common}
              className={cn(
                "flex min-h-14 flex-col justify-center rounded-md border px-3 py-2 text-left transition active:scale-[0.97]",
                kind === "image" ? "w-[76px]" : "",
                ring,
              )}>
              <span className="text-sm font-medium leading-tight">
                {option.value}
              </span>
              {showPrices && (
                <span className="mt-0.5 text-xs text-fg-soft">
                  {optionPrice(option)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {kind === "size-detail" && (
        <SizeMeasurements group={group} value={value} onSelect={onSelect} />
      )}
    </div>
  );
}

/** The chosen size's measurements, plus a table to compare every size. */
function SizeMeasurements({
  group,
  value,
  onSelect,
}: {
  group: ProductVariant;
  value: string | undefined;
  onSelect: (value: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const rows = group.options.flatMap((option) => {
    const detail = parseSizeOption(option.value);
    return detail ? [{ value: option.value, ...detail }] : [];
  });
  const current = rows.find((row) => row.value === value);
  const labels = rows[0]?.measures.map((m) => m.label) ?? [];
  // A table only works when every size lists the same measurements in order.
  const tableable =
    labels.length > 0 &&
    rows.length > 1 &&
    rows.every(
      (row) =>
        row.measures.length === labels.length &&
        row.measures.every(
          (m, i) => m.label.toLowerCase() === labels[i].toLowerCase(),
        ),
    );

  return (
    <div className="mt-3">
      {current &&
        (current.measures.length > 0 ? (
          <dl
            key={value} // fades in again for each size
            className="grid animate-fade-up gap-2 motion-reduce:animate-none"
            style={{
              gridTemplateColumns: `repeat(${Math.min(current.measures.length, 4)}, minmax(0, 1fr))`,
            }}>
            {current.measures.map((m) => (
              <div key={m.label} className="rounded-sm bg-bg-soft px-3 py-2">
                <dt className="text-xs text-fg-muted">{m.label}</dt>
                <dd className="text-sm font-semibold">{m.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="rounded-sm bg-bg-soft px-3 py-2 text-sm text-fg-soft">
            {current.details}
          </p>
        ))}

      {tableable && (
        <>
          <button
            type="button"
            aria-expanded={showAll}
            onClick={() => setShowAll((v) => !v)}
            className="mt-2.5 text-xs font-medium text-foreground underline underline-offset-2">
            {showAll ? "Hide size table" : "Compare all sizes"}
          </button>
          {showAll && (
            <table className="mt-2 w-full overflow-hidden rounded-sm text-left text-sm">
              <thead className="text-xs text-fg-muted">
                <tr className="border-b border-line">
                  <th className="py-2 pl-2 pr-2 font-medium">Size</th>
                  {labels.map((label) => (
                    <th key={label} className="py-2 pr-2 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const active = row.value === value;
                  return (
                    <tr
                      key={row.value}
                      onClick={() => onSelect(row.value)}
                      className={cn(
                        "cursor-pointer border-b border-line last:border-0",
                        active ? "bg-bg-soft font-semibold" : "",
                      )}>
                      <td className="py-2 pl-2 pr-2">{row.code}</td>
                      {row.measures.map((m) => (
                        <td key={m.label} className="py-2 pr-2">
                          {m.value}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

// ─── Description ──────────────────────────────────────────────────────────────

function ProductDescription({ description }: { description: string }) {
  const [expanded, setExpanded] = useState(false);
  if (!description) return null;

  const isLong = description.length > DESC_LIMIT;
  const visible =
    isLong && !expanded
      ? description.slice(0, DESC_LIMIT).trimEnd() + "…"
      : description;

  return (
    <div className="border-t border-line pt-4 sm:pt-5">
      <h2 className="heading mb-2 text-sm">About this product</h2>
      <p className="whitespace-pre-line text-sm leading-relaxed text-fg-soft sm:text-base">
        {visible}
      </p>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 text-sm font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {expanded ? "See less" : "See more"}
        </button>
      )}
    </div>
  );
}

// ─── Mobile buy bar ───────────────────────────────────────────────────────────

function MobileBuyBar({
  visible,
  total,
  detail,
  canBuy,
  onBuy,
}: {
  visible: boolean;
  total: number;
  detail: string;
  canBuy: boolean;
  onBuy: () => void;
}) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", stiffness: 420, damping: 40 }}
          className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-white/90 px-4 pt-2.5 backdrop-blur-xl md:hidden"
          style={{
            paddingBottom: "calc(0.625rem + env(safe-area-inset-bottom))",
          }}>
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold leading-tight">
                <AnimatedPrice value={total} />
              </p>
              {detail && (
                <p className="truncate text-xs text-fg-muted">{detail}</p>
              )}
            </div>
            <Button className="flex-1" onClick={onBuy} disabled={!canBuy}>
              Buy now
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── Quantity stepper ─────────────────────────────────────────────────────────

function QuantityStepper({
  qty,
  onChange,
}: {
  qty: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex h-11 items-center overflow-hidden rounded-full border border-line-strong bg-white">
      <StepperButton
        label="Decrease quantity"
        icon={<Minus size={14} />}
        onClick={() => onChange(Math.max(1, qty - 1))}
      />
      <span className="w-8 text-center text-sm font-bold" aria-live="polite">
        <span key={qty} className="inline-block animate-pop motion-reduce:animate-none">
          {qty}
        </span>
      </span>
      <StepperButton
        label="Increase quantity"
        icon={<Plus size={14} />}
        onClick={() => onChange(qty + 1)}
      />
    </div>
  );
}

function StepperButton({
  label,
  icon,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-full w-11 items-center justify-center transition-colors hover:bg-bg-soft active:bg-line">
      {icon}
    </button>
  );
}

// ─── Related Products ─────────────────────────────────────────────────────────

function RelatedProductsSection({ products }: { products: Product[] }) {
  if (!products.length) return null;

  return (
    <Section
      width="full"
      flush
      spacing="md"
      className="mt-10 border-t border-line sm:mt-14">
      <SectionHeader
        eyebrow="You may also like"
        title="From the same category."
      />
      <ProductGrid products={products} />
    </Section>
  );
}
