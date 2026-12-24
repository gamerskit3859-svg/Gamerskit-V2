"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import { Trash2, Plus } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { formatBDT } from "@/lib/format";
import { getOrderDeliveryCharge } from "@/lib/delivery";
import { allLocation } from "@/static/Location";
import type { Product } from "@/types/shared";
import {
  Button,
  Card,
  Input,
  Select,
  Textarea,
} from "@/components/ui";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import {
  addToLines,
  chooseProduct,
  LineOptions,
  ProductSearch,
  type ProductChoice,
} from "@/components/admin/OrderProducts";
import { useAllProducts } from "@/components/admin/useAllProducts";
import { cn } from "@/lib/cn";

type PaymentMethod = "cod" | "bkash" | "nagad" | "card" | "manual";
type PaymentType = "full" | "partial";

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: "cod", label: "Cash on Delivery" },
  { value: "bkash", label: "bKash" },
  { value: "nagad", label: "Nagad" },
  { value: "card", label: "Card" },
  { value: "manual", label: "Manual / other" },
];

type Line = ProductChoice & {
  key: string;
  title: string;
  image?: string;
  quantity: number;
  custom?: boolean;
  freeDelivery?: boolean;
  note?: string;
};

let nextKey = 1;
const k = () => `l_${nextKey++}`;

const eyebrow =
  "text-[10px] uppercase tracking-widest text-fg-muted";

export default function CustomOrderPage() {
  const router = useRouter();
  const products = useAllProducts();
  const [showSearch, setShowSearch] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState(0);
  const [advance, setAdvance] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cod");
  const [paymentType, setPaymentType] = useState<PaymentType>("partial");
  const [customer, setCustomer] = useState({
    name: "",
    phone: "",
    alternativePhone: "",
    email: "",
    address: "",
    district: "Dhaka City",
    thana: "",
  });
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locations = useMemo(() => allLocation(), []);
  const selectedDistrict = useMemo(
    () => locations.find((item) => item.district === customer.district),
    [locations, customer.district],
  );
  const thanas = useMemo(
    () => selectedDistrict?.thana.filter(Boolean) || [],
    [selectedDistrict],
  );

  function addProduct(p: Product) {
    setLines((cur) =>
      addToLines<Line>(cur, {
        ...chooseProduct(p),
        key: k(),
        title: p.title,
        image: p.images[0],
        quantity: 1,
        freeDelivery: p.freeDelivery === true,
      }),
    );
  }

  function addCustomLine() {
    setLines((cur) => [
      ...cur,
      {
        key: k(),
        title: "Custom item",
        unitPrice: 0,
        quantity: 1,
        custom: true,
      },
    ]);
  }

  function update(key: string, patch: Partial<Line>) {
    setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function removeLine(key: string) {
    setLines((cur) => cur.filter((l) => l.key !== key));
  }

  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const shippingFee = getOrderDeliveryCharge(
    lines.map((l) => ({ freeDelivery: l.freeDelivery })),
    customer.district,
  );
  const total = Math.max(0, subtotal + shippingFee - discount);
  const onlinePayment = paymentMethod === "bkash" || paymentMethod === "nagad";
  const paidAmount = onlinePayment && paymentType === "full" ? total : advance;
  const remaining = Math.max(0, total - paidAmount);

  async function submit() {
    if (lines.length === 0) {
      setError("Add at least one item.");
      return;
    }
    if (!customer.name || !customer.phone || !customer.address) {
      setError("Customer name, phone, and address are required.");
      return;
    }
    if (onlinePayment) {
      const senderDigits = customer.phone.replace(/\D/g, "");
      if (!/^01[3-9]\d{8}$/.test(senderDigits)) {
        setError("Customer phone must be a valid Bangladesh mobile number for bKash/Nagad orders.");
        return;
      }
      if (paymentType === "partial" && (advance <= 0 || advance >= total)) {
        setError("Partial paid amount must be greater than 0 and less than the total.");
        return;
      }
    }
    setSubmitting(true);
    setError(null);
    try {
      const token = getAdminToken();
      const noteParts = [
        notes.trim(),
        customer.alternativePhone.trim()
          ? `Alternative phone: ${customer.alternativePhone.trim()}`
          : "",
      ].filter(Boolean);
      const customerPayload = {
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        address: customer.address,
        district: customer.district,
        thana: customer.thana,
      };
      const r = await api.createOrder({
        customer: customerPayload,
        items: lines.map((l) => ({
          productId: l.productId,
          title: l.title,
          image: l.image,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          selectedVariants: l.selectedVariants,
          variantSku: l.variantSku,
          custom: l.custom ?? false,
          note: l.note,
        })),
        shippingFee,
        discount,
        advance: paidAmount,
        paymentMethod,
        paymentType: onlinePayment ? paymentType : null,
        paidAmount,
        dueAmount: remaining,
        senderNumber: onlinePayment ? customer.phone : null,
        source: "manual",
        notes: noteParts.join("\n"),
      }, token ?? undefined);
      router.push(`/admin/orders/${r.order._id}`);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <AdminPageHeader
        title="New custom order"
        description="Build a manual order with custom prices, ad-hoc line items, and flexible payment. Fires a Purchase event with the final value."
      />

      <div className="grid items-start gap-4 sm:gap-6 lg:grid-cols-[1fr_360px]">
        <Card tone="soft" padding="md">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">Items</h2>
            <div className="flex w-full gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">
              <Button
                variant="ghost"
                size="sm"
                onClick={addCustomLine}
              >
                <Plus size={12} /> Custom item
              </Button>
              <Button size="sm" onClick={() => setShowSearch(true)}>
                <Plus size={12} /> Add product
              </Button>
            </div>
          </div>

          {lines.length === 0 ? (
            <div className="py-12 text-center text-sm text-fg-muted">
              No items yet. Add a product or a custom line.
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              <AnimatePresence initial={false}>
                {lines.map((l) => (
                  <motion.li
                    layout
                    key={l.key}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    className="rounded-lg border border-line bg-white p-3 sm:flex sm:flex-wrap sm:items-center sm:gap-3"
                  >
                    {/* Two stacked rows on a phone — thumbnail and title, then
                        the numbers — and the original single row from sm, where
                        both wrappers go display:contents. */}
                    <div className="flex items-center gap-3 sm:contents">
                    <div className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded bg-bg-soft">
                      {l.image && (
                        <Image
                          src={l.image}
                          alt=""
                          fill
                          sizes="48px"
                          className="object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 sm:min-w-[140px]">
                      <Input
                        value={l.title}
                        aria-label="Item title"
                        onChange={(e) =>
                          update(l.key, { title: e.target.value })
                        }
                        readOnly={!l.custom}
                      />
                      <LineOptions
                        product={products.find((p) => p._id === l.productId)}
                        selected={l.selectedVariants}
                        onChange={(choice) => update(l.key, choice)}
                      />
                    </div>
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-3 sm:mt-0 sm:contents">
                    <div className="flex flex-col gap-0.5">
                      <span className={eyebrow}>Price</span>
                      <Input
                        className="!w-24 !py-1.5 text-right"
                        type="number"
                        min={0}
                        value={l.unitPrice}
                        onChange={(e) =>
                          update(l.key, {
                            unitPrice: Math.max(0, Number(e.target.value)),
                          })
                        }
                      />
                      {l.originalPrice !== undefined &&
                        l.originalPrice !== l.unitPrice && (
                          <span className="text-[10px] text-fg-muted line-through">
                            {formatBDT(l.originalPrice)}
                          </span>
                        )}
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className={eyebrow}>Qty</span>
                      <Input
                        className="!w-16 !py-1.5 text-right"
                        type="number"
                        min={1}
                        value={l.quantity}
                        onChange={(e) =>
                          update(l.key, {
                            quantity: Math.max(1, Number(e.target.value)),
                          })
                        }
                      />
                    </div>
                    <div className="whitespace-nowrap text-right font-semibold sm:min-w-[80px]">
                      {formatBDT(l.unitPrice * l.quantity)}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeLine(l.key)}
                      className="rounded-full p-2 hover:bg-bg-soft"
                      aria-label="Remove"
                    >
                      <Trash2 size={14} />
                    </button>
                    </div>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}

          <div className="mt-5 grid gap-3 border-t border-line pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1">
              <span className={eyebrow}>Shipping fee (auto)</span>
              <div className="flex h-11 items-center rounded-[var(--radius-sm)] border border-line bg-bg-soft px-3 text-sm font-medium">
                {shippingFee === 0 ? "Free delivery" : formatBDT(shippingFee)}
              </div>
            </div>
            <NumField label="Discount" value={discount} onChange={setDiscount} />
            <div className="flex flex-col gap-1">
              <span className={eyebrow}>Payment</span>
              <Select
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as PaymentMethod)
                }
              >
                {PAYMENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>
            {onlinePayment && (
              <div className="flex flex-col gap-1">
                <span className={eyebrow}>Payment type</span>
                <Select
                  value={paymentType}
                  onChange={(e) => {
                    const next = e.target.value as PaymentType;
                    setPaymentType(next);
                    if (next === "full") setAdvance(total);
                  }}
                >
                  <option value="partial">Partial Payment</option>
                  <option value="full">Full Payment</option>
                </Select>
              </div>
            )}
            <NumField
              label={onlinePayment ? "Paid amount" : "Advance paid"}
              value={paidAmount}
              disabled={onlinePayment && paymentType === "full"}
              onChange={setAdvance}
            />
          </div>
        </Card>

        <aside className="flex flex-col gap-4">
          <Card tone="soft" padding="md">
            <h2 className="mb-3 font-semibold">Customer</h2>
            <div className="grid gap-2">
              <Input
                placeholder="Full name"
                value={customer.name}
                onChange={(e) =>
                  setCustomer({ ...customer, name: e.target.value })
                }
              />
              <Input
                placeholder="Phone"
                value={customer.phone}
                onChange={(e) =>
                  setCustomer({ ...customer, phone: e.target.value })
                }
              />
              <Input
                placeholder="Alternative phone (optional)"
                value={customer.alternativePhone}
                onChange={(e) =>
                  setCustomer({ ...customer, alternativePhone: e.target.value })
                }
              />
              <Input
                placeholder="Email (optional)"
                value={customer.email}
                onChange={(e) =>
                  setCustomer({ ...customer, email: e.target.value })
                }
              />
              <Textarea
                placeholder="Address"
                value={customer.address}
                onChange={(e) =>
                  setCustomer({ ...customer, address: e.target.value })
                }
              />
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className={eyebrow}>District</span>
                  <Select
                    value={customer.district}
                    onChange={(e) =>
                      setCustomer({
                        ...customer,
                        district: e.target.value,
                        thana: "",
                      })
                    }
                  >
                    <option value="">Select district</option>
                    {locations.map((item) => (
                      <option key={item.name} value={item.district}>
                        {item.district}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className={eyebrow}>Thana / Area</span>
                  <Select
                    value={customer.thana}
                    onChange={(e) =>
                      setCustomer({ ...customer, thana: e.target.value })
                    }
                    disabled={!customer.district}
                  >
                    <option value="">Select thana</option>
                    {thanas.map((thana) => (
                      <option key={thana} value={thana}>
                        {thana}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              <Textarea
                placeholder="Internal notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </Card>

          <div className="glass-strong sticky top-24 rounded-2xl p-5">
            <h2 className="mb-3 font-semibold">Summary</h2>
            <Row label="Subtotal" value={subtotal} />
            <Row label="Shipping" value={shippingFee} />
            <Row label="Discount" value={-discount} />
            <Row label="Paid" value={-paidAmount} />
            <div className="mt-2 border-t border-line pt-2">
              <Row label="Total" value={total} bold />
              <Row label="Due" value={remaining} bold />
            </div>
            {error && <div className="mt-3 text-sm text-red-600">{error}</div>}
            <Button
              onClick={submit}
              disabled={submitting}
              className="mt-4 w-full justify-center"
            >
              {submitting ? "Saving…" : `Create order · ${formatBDT(total)}`}
            </Button>
          </div>
        </aside>
      </div>

      <ProductSearch
        open={showSearch}
        products={products}
        onPick={addProduct}
        onClose={() => setShowSearch(false)}
      />
    </div>
  );
}

function NumField({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  disabled?: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className={eyebrow}>{label}</span>
      <Input
        className="text-right"
        type="number"
        min={0}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
      />
    </label>
  );
}

function Row({
  label,
  value,
  bold,
}: {
  label: string;
  value: number;
  bold?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex justify-between py-0.5 text-sm",
        bold && "font-semibold",
      )}
    >
      <span className={bold ? "" : "text-fg-soft"}>{label}</span>
      <span className="tabular-nums">{formatBDT(value)}</span>
    </div>
  );
}
