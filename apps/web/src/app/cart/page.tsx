"use client";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import { AnimatedPrice } from "@/components/AnimatedPrice";
import { useCart } from "@/lib/cart";
import { useFreshCart } from "@/lib/use-fresh-cart";
import { DELIVERY_FEE_RANGE } from "@/lib/delivery";
import { CartAddOns } from "@/components/AddOns";
import { LinkButton, Card, Section } from "@/components/ui";

export default function CartPage() {
  useFreshCart();
  const lines = useCart((s) => s.lines);
  const setQty = useCart((s) => s.setQty);
  const remove = useCart((s) => s.remove);
  const subtotal = useCart((s) => s.subtotal());
  // One free-delivery item covers the whole order.
  const freeDelivery = lines.some((l) => l.freeDelivery);

  return (
    <Section width="narrow" spacing="md" className="!max-w-[1100px]">
      <span className="block text-xs font-medium uppercase tracking-[0.18em] text-fg-soft">
        Bag
      </span>
      <h1 className="heading mt-2 mb-10 text-[clamp(36px,5vw,64px)] leading-[1.06]">Your bag.</h1>

      {lines.length === 0 ? (
        <Card tone="soft" padding="lg" className="text-center">
          <p className="mb-6 text-fg-soft">Your bag is empty.</p>
          <LinkButton href="/shop">Start shopping</LinkButton>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex flex-col gap-3">
            <AnimatePresence initial={false}>
              {lines.map((l) => (
                <motion.div
                  layout
                  key={l.id ?? l.productId}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                >
                  <Card tone="soft" padding="sm" className="flex gap-4">
                    <div className="relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-lg bg-white">
                      {l.image && (
                        <Image
                          src={l.image}
                          alt={l.title}
                          fill
                          sizes="80px"
                          className="object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/product/${l.slug}`}
                        className="heading line-clamp-4 text-[13px] leading-tight md:text-base md:leading-tight hover:underline"
                      >
                        {l.title}
                      </Link>
                      {l.selectedVariants && Object.keys(l.selectedVariants).length > 0 && (
                        <div className="mt-1 text-xs text-fg-muted">
                          {Object.entries(l.selectedVariants)
                            .map(([name, value]) => `${name}: ${value}`)
                            .join(" / ")}
                        </div>
                      )}
                      <div className="mt-3 flex items-center gap-3">
                        <div className="flex items-center rounded-full border border-line-strong">
                          <button
                            type="button"
                            onClick={() => setQty(l.id ?? l.productId, l.quantity - 1)}
                            className="h-8 w-8 rounded-l-full transition-colors hover:bg-bg-soft"
                            aria-label="Decrease quantity"
                          >
                            −
                          </button>
                          <span className="w-8 text-center text-sm">
                            <span
                              key={l.quantity}
                              className="inline-block animate-pop motion-reduce:animate-none"
                            >
                              {l.quantity}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setQty(l.id ?? l.productId, l.quantity + 1)}
                            className="h-8 w-8 rounded-r-full transition-colors hover:bg-bg-soft"
                            aria-label="Increase quantity"
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => remove(l.id ?? l.productId)}
                          className="text-sm text-fg-muted underline underline-offset-4 transition-colors hover:text-foreground"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    <div className="whitespace-nowrap text-right font-semibold">
                      <AnimatedPrice value={l.unitPrice * l.quantity} />
                    </div>
                  </Card>
                </motion.div>
              ))}
            </AnimatePresence>
            <CartAddOns />
          </div>

          <aside className="glass-strong sticky top-24 h-fit rounded-[var(--radius-lg)] p-6">
            <h2 className="heading text-lg">Summary</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-fg-soft">Subtotal</dt>
                <dd>
                  <AnimatedPrice value={subtotal} />
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-fg-soft">Delivery</dt>
                <dd>
                  {freeDelivery
                    ? "Free"
                    : `৳${DELIVERY_FEE_RANGE.min}–${DELIVERY_FEE_RANGE.max}, by district`}
                </dd>
              </div>
              <div className="mt-2 flex justify-between border-t border-line pt-3 text-base font-semibold">
                <dt>{freeDelivery ? "Total" : "Total before delivery"}</dt>
                <dd>
                  <AnimatedPrice value={subtotal} />
                </dd>
              </div>
            </dl>
            <LinkButton href="/checkout" className="mt-6 w-full">
              Continue to checkout
            </LinkButton>
            <p className="mt-3 text-center text-xs text-fg-muted">
              Cash on delivery across Bangladesh.{" "}
              <Link href="/returns" className="underline underline-offset-4">
                7-day exchange
              </Link>
            </p>
          </aside>
        </div>
      )}
    </Section>
  );
}
