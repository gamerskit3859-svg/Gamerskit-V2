"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Sparkles } from "lucide-react";
import { useCart } from "@/lib/cart";
import { useFreshCart } from "@/lib/use-fresh-cart";
import { useAuth } from "@/lib/auth";
import { formatBDT } from "@/lib/format";
import {
  createEventId,
  getBrowserMeta,
  track,
  trackInitiateCheckout,
  trackPurchase,
} from "@/lib/tracking";
import { api, apiErrorMessage } from "@/lib/api";
import { getOrderDeliveryCharge } from "@/lib/delivery";
import { Button, LinkButton, Section, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";
import { allLocation } from "@/static/Location";

type PaymentMethod = "cod" | "bkash" | "nagad";
type PaymentType = "full" | "partial";

type OrderSuccess = {
  orderNumber: string;
  total: number;
  paymentMethod: PaymentMethod;
};

interface CheckoutForm {
  name: string;
  phone: string;
  email: string;
  address: string;
  district: string;
  thana: string;
  paymentMethod: PaymentMethod;
  paymentType: PaymentType;
  paidAmount: string;
  senderNumber: string;
  notes: string;
}

const PAYMENT_OPTIONS: Array<{ id: PaymentMethod; label: string; hint: string }> = [
  { id: "cod", label: "Cash on Delivery", hint: "Pay when you receive." },
  { id: "bkash", label: "bKash", hint: "Send advance to 01303-775977." },
  { id: "nagad", label: "Nagad", hint: "Send advance to 01303-775977." },
];

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cod: "Cash on Delivery",
  bkash: "bKash",
  nagad: "Nagad",
};

/** Bangla digits typed on a Bangla keyboard, as ordinary ones. */
function asciiDigits(value: string) {
  return value.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
}

/** A Bangladeshi mobile number as 01XXXXXXXXX, or null if it isn't one. */
function mobileNumber(value: string) {
  const digits = asciiDigits(value)
    .replace(/\D/g, "")
    .replace(/^(00)?88(?=01)/, "");
  return /^01[3-9]\d{8}$/.test(digits) ? digits : null;
}

type FormErrors = Partial<Record<keyof CheckoutForm, string>>;
/** In page order, so the first problem is the one scrolled to. */
const CHECKED_FIELDS = [
  "name",
  "phone",
  "email",
  "address",
  "district",
  "thana",
  "paidAmount",
  "senderNumber",
] as const;

interface AppliedCoupon {
  code: string;
  type: "percent" | "fixed";
  value: number;
}

export default function CheckoutPage() {
  const router = useRouter();
  useFreshCart();
  const lines = useCart((s) => s.lines);
  const subtotal = useCart((s) => s.subtotal());
  const clear = useCart((s) => s.clear);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<OrderSuccess | null>(null);
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  // Problems show once the shopper has tried to order, then follow the typing.
  const [showErrors, setShowErrors] = useState(false);

  // A signed-in customer does not have to type what their profile already says.
  const [form, setForm] = useState<CheckoutForm>(() => {
    const u = useAuth.getState().user;
    return {
      name: u?.name ?? "",
      phone: u?.phone ?? "",
      email: u?.email ?? "",
      address: "",
      district: "Dhaka City",
      thana: "",
      paymentMethod: "cod",
      paymentType: "full",
      paidAmount: "",
      senderNumber: "",
      notes: "",
    };
  });

  const locations = useMemo(() => allLocation(), []);

  const selectedDistrict = useMemo(
    () => locations.find((item) => item.district === form.district),
    [locations, form.district],
  );

  const thanas = useMemo(() => selectedDistrict?.thana.filter(Boolean) || [], [selectedDistrict]);

  useEffect(() => {
    if (lines.length === 0) return;

    const user = useAuth.getState().user;
    trackInitiateCheckout(
      lines,
      user
        ? {
            email: user.email,
            phone: user.phone,
            firstName: user.name?.split(" ")[0],
            lastName: user.name?.split(" ").slice(1).join(" "),
          }
        : undefined,
    );

    // intentionally only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (lines.length === 0 && !success) {
    return (
      <Section width="narrow" spacing="lg" className="!max-w-2xl text-center">
        <h1 className="heading text-[clamp(36px,5vw,64px)] leading-[1.06]">Your bag is empty.</h1>

        <LinkButton href="/shop" className="mt-6">
          Browse shop
        </LinkButton>
      </Section>
    );
  }

  const deliveryCharge = getOrderDeliveryCharge(
    lines.map((l) => ({ freeDelivery: l.freeDelivery })),
    form.district,
  );
  // Worked out the way the server does, which has the final say.
  const discount = !coupon
    ? 0
    : coupon.type === "percent"
      ? Math.round((subtotal * coupon.value) / 100)
      : Math.min(coupon.value, subtotal);
  const total = Math.max(0, subtotal + deliveryCharge - discount);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const isMobilePayment = form.paymentMethod === "bkash" || form.paymentMethod === "nagad";
  const paidAmount =
    isMobilePayment && form.paymentType === "full" ? total : Number(form.paidAmount || 0);
  const dueAmount = isMobilePayment ? Math.max(0, total - paidAmount) : total;
  const phone = mobileNumber(form.phone);
  const senderNumber = mobileNumber(form.senderNumber);

  const problems: FormErrors = {
    name: form.name.trim().length < 2 ? "Enter your full name." : undefined,
    phone: phone ? undefined : "Enter an 11-digit mobile number, like 01712345678.",
    email:
      form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())
        ? "Check the email address, or leave it empty."
        : undefined,
    address: form.address.trim().length < 5 ? "Enter your house, road and area." : undefined,
    district: form.district ? undefined : "Choose your district.",
    thana: form.thana ? undefined : "Choose your thana.",
    paidAmount:
      isMobilePayment && form.paymentType === "partial" && !(paidAmount > 0 && paidAmount < total)
        ? `Enter an amount between ৳1 and ${formatBDT(total - 1)}.`
        : undefined,
    senderNumber:
      isMobilePayment && !senderNumber
        ? "Enter the 11-digit number you sent the money from."
        : undefined,
  };
  const errors: FormErrors = showErrors ? problems : {};

  function update(patch: Partial<CheckoutForm>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const firstProblem = CHECKED_FIELDS.find((field) => problems[field]);
    if (firstProblem) {
      setShowErrors(true);
      const el = document.getElementById(`checkout-${firstProblem}`);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    void submitOrder();
  }

  async function submitOrder() {
    setSubmitting(true);
    setError(null);

    try {
      track({
        event: "AddPaymentInfo",
        currency: "BDT",
        value: total,
        contentIds: lines.map((l) => l.productId),
        user: {
          email: form.email.trim() || undefined,
          phone: phone ?? form.phone,
          firstName: form.name.split(" ")[0],
          lastName: form.name.split(" ").slice(1).join(" "),
        },
      });

      const purchaseEventId = createEventId();
      const browserMeta = getBrowserMeta();
      const cartLines = [...lines];

      const { order, eventId } = await api.createOrder({
        customer: {
          name: form.name.trim(),
          phone: phone ?? form.phone,
          email: form.email.trim() || undefined,
          address: form.address.trim(),
          district: form.district,
          thana: form.thana,
        },
        items: lines.map((l) => ({
          productId: l.productId,
          title: l.title,
          image: l.image,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          selectedVariants: l.selectedVariants,
          variantSku: l.variantSku,
          variantPrice: l.unitPrice,
        })),
        shippingFee: deliveryCharge,
        discount,
        couponCode: coupon?.code,
        advance: isMobilePayment ? paidAmount : 0,
        paymentMethod: form.paymentMethod,
        paymentType: isMobilePayment ? form.paymentType : null,
        paidAmount: isMobilePayment ? paidAmount : 0,
        dueAmount: isMobilePayment ? dueAmount : total,
        senderNumber: isMobilePayment ? senderNumber : null,
        source: "storefront",
        notes: form.notes,
        eventId: purchaseEventId,
        ...browserMeta,
      });

      trackPurchase({
        eventId,
        orderId: order.orderNumber,
        value: order.total,
        items: order.items.map((item) => ({
          id: item.productId ?? `custom-${item.title}`, // same id the server CAPI event sends
          name: item.title,
          category: cartLines.find((line) => line.productId === item.productId)?.category,
          price: item.unitPrice,
          quantity: item.quantity,
        })),
        user: {
          email: form.email.trim() || undefined,
          phone: phone ?? form.phone,
          firstName: form.name.split(" ")[0],
          lastName: form.name.split(" ").slice(1).join(" "),
        },
      });

      setSuccess({
        orderNumber: order.orderNumber,
        total: order.total,
        paymentMethod: order.paymentMethod as PaymentMethod,
      });
      clear();
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Section width="narrow" spacing="sm" className="!max-w-[1100px]">
        <h1 className="heading text-3xl md:text-5xl">Checkout</h1>
        <a
          href="#order-summary"
          className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm text-fg-soft underline underline-offset-4 lg:hidden"
        >
          {itemCount} item{itemCount === 1 ? "" : "s"}, total {formatBDT(total)}
        </a>

        <form
          noValidate
          onSubmit={handleSubmit}
          className="mt-4 grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10"
        >
          <div className="grid gap-8">
            <section aria-labelledby="delivery-heading" className="grid gap-4">
              <h2 id="delivery-heading" className="heading text-lg">
                Delivery details
              </h2>
              <Field
                id="name"
                label="Full name"
                autoComplete="name"
                value={form.name}
                error={errors.name}
                onChange={(name) => update({ name })}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  id="phone"
                  label="Mobile number"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="01XXXXXXXXX"
                  value={form.phone}
                  error={errors.phone}
                  onChange={(value) => update({ phone: value })}
                />
                <Field
                  id="email"
                  label="Email (optional)"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={form.email}
                  error={errors.email}
                  onChange={(email) => update({ email })}
                />
              </div>
              <Field
                id="address"
                label="Address"
                autoComplete="street-address"
                placeholder="House, road, area"
                value={form.address}
                error={errors.address}
                onChange={(address) => update({ address })}
              />
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                <Choice
                  id="district"
                  label="District"
                  placeholder="Choose district"
                  options={locations.map((item) => item.district)}
                  value={form.district}
                  error={errors.district}
                  onChange={(district) => update({ district, thana: "" })}
                />
                <Choice
                  id="thana"
                  label="Thana"
                  placeholder="Choose thana"
                  options={thanas}
                  value={form.thana}
                  error={errors.thana}
                  disabled={!form.district}
                  onChange={(thana) => update({ thana })}
                />
              </div>
              <label className="grid gap-1.5 text-sm">
                Order notes (optional)
                <Textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => update({ notes: e.target.value })}
                  className="!text-base lg:!text-sm"
                />
              </label>
            </section>

            <fieldset className="grid gap-3">
              <legend className="heading mb-3 text-lg">Payment</legend>
              {PAYMENT_OPTIONS.map((option) => (
                <label
                  key={option.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-md border p-4 transition-colors",
                    form.paymentMethod === option.id
                      ? "border-foreground bg-bg-soft"
                      : "border-line-strong",
                  )}
                >
                  <input
                    type="radio"
                    name="payment"
                    checked={form.paymentMethod === option.id}
                    onChange={() =>
                      update({ paymentMethod: option.id, paymentType: "full", paidAmount: "" })
                    }
                    className="h-5 w-5 accent-foreground"
                  />
                  <span>
                    <span className="block font-medium">{option.label}</span>
                    <span className="block text-sm text-fg-soft">{option.hint}</span>
                  </span>
                </label>
              ))}

              {isMobilePayment && (
                <div className="grid gap-4 rounded-md bg-bg-soft p-4">
                  <p className="text-sm">
                    Send the money with {PAYMENT_LABELS[form.paymentMethod]} to{" "}
                    <strong className="whitespace-nowrap">01303-775977</strong>, then tell us the
                    number you sent it from.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(["full", "partial"] as PaymentType[]).map((type) => (
                      <label
                        key={type}
                        className={cn(
                          "flex min-h-11 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-sm",
                          form.paymentType === type
                            ? "border-foreground font-medium"
                            : "border-line-strong",
                        )}
                      >
                        <input
                          type="radio"
                          name="paymentType"
                          checked={form.paymentType === type}
                          onChange={() => update({ paymentType: type, paidAmount: "" })}
                          className="h-4 w-4 accent-foreground"
                        />
                        {type === "full" ? `Full, ${formatBDT(total)}` : "Part of it"}
                      </label>
                    ))}
                  </div>
                  {form.paymentType === "partial" && (
                    <Field
                      id="paidAmount"
                      label="Amount sent (৳)"
                      inputMode="numeric"
                      value={form.paidAmount}
                      error={errors.paidAmount}
                      onChange={(value) =>
                        update({ paidAmount: asciiDigits(value).replace(/[^\d.]/g, "") })
                      }
                    />
                  )}
                  <Field
                    id="senderNumber"
                    label={`Your ${PAYMENT_LABELS[form.paymentMethod]} number`}
                    type="tel"
                    inputMode="tel"
                    placeholder="01XXXXXXXXX"
                    value={form.senderNumber}
                    error={errors.senderNumber}
                    onChange={(value) => update({ senderNumber: value })}
                  />
                </div>
              )}
            </fieldset>
          </div>

          <aside
            id="order-summary"
            className="scroll-mt-28 rounded-lg border border-line p-5 lg:sticky lg:top-28 lg:p-6"
          >
            <div className="flex items-center justify-between">
              <h2 className="heading text-lg">Your order</h2>
              <Link
                href="/cart"
                className="text-sm text-fg-soft underline underline-offset-4 hover:text-foreground"
              >
                Edit bag
              </Link>
            </div>

            <ul className="mt-4 grid gap-3">
              {lines.map((l) => (
                <li key={l.id ?? l.productId} className="flex items-center gap-3">
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-sm bg-bg-soft">
                    {l.image && (
                      <Image src={l.image} alt="" fill sizes="56px" className="object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="heading line-clamp-3 text-[13px] leading-tight">{l.title}</div>
                    <div className="line-clamp-2 text-xs text-fg-soft">
                      {[`Qty ${l.quantity}`, ...Object.values(l.selectedVariants ?? {})].join(
                        " · ",
                      )}
                    </div>
                  </div>
                  <div className="text-sm font-medium">{formatBDT(l.unitPrice * l.quantity)}</div>
                </li>
              ))}
            </ul>

            <CouponBox
              subtotal={subtotal}
              applied={coupon}
              discount={discount}
              onChange={(next) => {
                setCoupon(next);
                setError(null);
              }}
            />

            <dl className="mt-5 grid gap-2 border-t border-line pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-fg-soft">Subtotal</dt>
                <dd>{formatBDT(subtotal)}</dd>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <dt>Coupon {coupon?.code}</dt>
                  <dd>−{formatBDT(discount)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-fg-soft">Delivery{form.district && ` to ${form.district}`}</dt>
                <dd>{deliveryCharge === 0 ? "Free" : formatBDT(deliveryCharge)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-3 text-lg font-semibold">
                <dt>Total</dt>
                <dd>{formatBDT(total)}</dd>
              </div>
              {isMobilePayment &&
                form.paymentType === "partial" &&
                paidAmount > 0 &&
                paidAmount < total && (
                  <div className="flex justify-between">
                    <dt className="text-fg-soft">To pay on delivery</dt>
                    <dd>{formatBDT(dueAmount)}</dd>
                  </div>
                )}
            </dl>

            {error && (
              <p role="alert" className="mt-4 text-sm text-red-600">
                The order wasn&apos;t placed. {error}
              </p>
            )}
            <Button type="submit" size="lg" disabled={submitting} className="mt-5 w-full">
              {submitting ? "Placing order…" : `Place order · ${formatBDT(total)}`}
            </Button>
            <p className="mt-3 text-center text-xs text-fg-soft">
              <Link href="/returns" className="underline underline-offset-4">
                7-day exchange
              </Link>{" "}
              if there is no physical damage.
            </p>
          </aside>
        </form>
      </Section>
      <OrderSuccessModal
        success={success}
        onTrack={() => {
          if (success) router.push(`/order/${success.orderNumber}`);
        }}
        onContinue={() => router.push("/shop")}
      />
    </>
  );
}

const controlClass = (error?: string) =>
  cn(
    // 16px on phones: anything smaller makes iOS zoom the page.
    "h-12 w-full rounded-md border bg-white px-3.5 text-base transition-colors placeholder:text-fg-muted focus:outline-none focus:ring-4 focus:ring-black/5 disabled:bg-bg-soft disabled:text-fg-muted lg:text-sm",
    error ? "border-red-600" : "border-line-strong focus:border-foreground",
  );

function FieldError({ id, error }: { id: string; error?: string }) {
  return error ? (
    <span id={`checkout-${id}-error`} className="text-sm text-red-600">
      {error}
    </span>
  ) : null;
}

function Field({
  id,
  label,
  error,
  onChange,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "onChange"> & {
  id: keyof CheckoutForm;
  label: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid content-start gap-1.5 text-sm">
      {label}
      <input
        {...input}
        id={`checkout-${id}`}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `checkout-${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={controlClass(error)}
      />
      <FieldError id={id} error={error} />
    </label>
  );
}

function Choice({
  id,
  label,
  placeholder,
  options,
  value,
  error,
  disabled,
  onChange,
}: {
  id: keyof CheckoutForm;
  label: string;
  placeholder: string;
  options: string[];
  value: string;
  error?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid min-w-0 content-start gap-1.5 text-sm">
      {label}
      <select
        id={`checkout-${id}`}
        value={value}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `checkout-${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={controlClass(error)}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <FieldError id={id} error={error} />
    </label>
  );
}

function CouponBox({
  subtotal,
  applied,
  discount,
  onChange,
}: {
  subtotal: number;
  applied: AppliedCoupon | null;
  discount: number;
  onChange: (coupon: AppliedCoupon | null) => void;
}) {
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function apply() {
    const wanted = code.trim();
    if (!wanted) {
      setProblem("Enter a coupon code first.");
      return;
    }
    setChecking(true);
    setProblem(null);
    try {
      const { coupon } = await api.validateCoupon(wanted, subtotal);
      onChange({ code: coupon.code, type: coupon.type, value: coupon.value });
      setCode("");
    } catch (e) {
      setProblem(apiErrorMessage(e));
    } finally {
      setChecking(false);
    }
  }

  if (applied) {
    return (
      <div className="mt-5 flex items-center justify-between gap-3 rounded-md bg-emerald-50 py-1 pl-4 pr-1 text-sm text-emerald-800">
        <span role="status">
          <strong className="font-semibold">{applied.code}</strong> applied, you save{" "}
          {formatBDT(discount)}
        </span>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="h-11 px-3 underline underline-offset-4"
        >
          Remove
        </button>
      </div>
    );
  }

  return (
    <div className="mt-5">
      <label htmlFor="checkout-coupon" className="text-sm">
        Coupon code
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id="checkout-coupon"
          value={code}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? "checkout-coupon-error" : undefined}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            setProblem(null);
          }}
          onKeyDown={(e) => {
            // Enter here applies the coupon; it must not place the order.
            if (e.key !== "Enter") return;
            e.preventDefault();
            void apply();
          }}
          className={controlClass(problem ?? undefined)}
        />
        <Button
          variant="secondary"
          type="button"
          className="!h-12 shrink-0"
          disabled={checking}
          onClick={() => void apply()}
        >
          {checking ? "Checking…" : "Apply"}
        </Button>
      </div>
      {problem && (
        <p id="checkout-coupon-error" role="alert" className="mt-1.5 text-sm text-red-600">
          {problem}
        </p>
      )}
    </div>
  );
}

function OrderSuccessModal({
  success,
  onTrack,
  onContinue,
}: {
  success: OrderSuccess | null;
  onTrack: () => void;
  onContinue: () => void;
}) {
  return (
    <AnimatePresence>
      {success && (
        <motion.div
          className="fixed inset-0 z-[1000] flex items-end justify-center bg-scrim/45 px-3 py-4 backdrop-blur-sm sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-success-title"
        >
          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-md overflow-hidden rounded-2xl border border-white/70 bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-green-50 to-transparent" />
            <div className="pointer-events-none absolute right-5 top-5 text-green-500">
              <motion.div
                animate={{ rotate: [0, 8, -8, 0], scale: [1, 1.08, 1] }}
                transition={{ duration: 1.8, repeat: Infinity, repeatDelay: 0.8 }}
              >
                <Sparkles size={22} />
              </motion.div>
            </div>

            <div className="relative text-center">
              <motion.div
                initial={{ scale: 0.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.08, type: "spring", stiffness: 220, damping: 16 }}
                className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-50 text-green-600 ring-8 ring-green-50/60"
              >
                <CheckCircle2 size={34} />
              </motion.div>

              <h2 id="order-success-title" className="heading mt-5 text-2xl text-foreground">
                Congratulations!
              </h2>
              <p className="mt-2 text-sm leading-6 text-fg-soft">
                Your order has been placed successfully.
              </p>
            </div>

            <div className="relative mt-5 rounded-xl border border-line bg-bg-soft p-4 text-sm">
              <div className="flex justify-between gap-4 border-b border-line pb-2">
                <span className="text-fg-soft">Order number</span>
                <span className="break-all text-right font-mono font-medium">
                  {success.orderNumber}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-b border-line py-2">
                <span className="text-fg-soft">Total amount</span>
                <span className="font-semibold">{formatBDT(success.total)}</span>
              </div>
              <div className="flex justify-between gap-4 pt-2">
                <span className="text-fg-soft">Payment method</span>
                <span className="font-medium">{PAYMENT_LABELS[success.paymentMethod]}</span>
              </div>
            </div>

            <div className="relative mt-6 grid gap-2 sm:grid-cols-2">
              <Button onClick={onTrack} className="w-full">
                Track Order
              </Button>
              <Button variant="secondary" onClick={onContinue} className="w-full">
                Continue Shopping
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
