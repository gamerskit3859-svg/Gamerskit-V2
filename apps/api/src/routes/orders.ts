import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import {
  NON_REVENUE_ORDER_STATUSES,
  ORDER_STATUSES,
  OrderModel,
  type OrderStatus,
} from "../models/Order.js";
import { ProductModel } from "../models/Product.js";
import { CouponModel } from "../models/Coupon.js";
import { getEffectivePrice, getOptionEffectivePrice } from "../lib/pricing.js";
import { getOrderDeliveryCharge } from "../lib/delivery.js";
import { adminRequired, authPayloadFromRequest, userWithRole } from "../lib/auth.js";
import { withUnitCosts } from "../lib/costs.js";
import { applyCoupon } from "../lib/coupons.js";
import { escapeRegex } from "../lib/escape-regex.js";
import { firstIp, newEventId } from "../lib/fb.js";
import { sendShopEvent } from "../lib/shop-events.js";
import { setPrivateNoStore } from "../lib/http.js";
import {
  moveStock,
  orderStockLines,
  selectionKey,
  settleOrderItems,
  toSelection,
  type ItemsBack,
} from "../lib/stock.js";
import { PUBLIC_ORDER_FIELDS, toPublicOrder } from "../lib/public-order.js";
import {
  COURIER_PROBLEM_FILTER,
  fetchCourierStatus,
  hasCourierIdentifier,
  persistCourierStatus,
} from "../lib/courier-sync.js";
import {
  buildDhakaDateRangeFilter,
  dhakaOrderDateKey,
} from "../lib/timezone.js";

const router = Router();

/**
 * Sort options exposed by the admin order list. Each one ends with a createdAt
 * component so orders that tie on the primary key keep a stable order across
 * pages instead of shuffling between requests.
 */
const ORDER_SORTS: Record<string, Record<string, 1 | -1>> = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  total_desc: { total: -1, createdAt: -1 },
  total_asc: { total: 1, createdAt: -1 },
};

const lineSchema = z.object({
  productId: z.string().optional(),
  title: z.string(),
  image: z.string().optional(),
  unitPrice: z.number().min(0),
  quantity: z.number().int().min(1).max(10_000),
  selectedVariants: z.record(z.string(), z.string()).optional(),
  variantSku: z.string().optional(),
  variantPrice: z.number().min(0).optional(),
  custom: z.boolean().optional(),
  note: z.string().optional(),
});

type OrderVariantOption = {
  value?: unknown;
  stock?: unknown;
  sku?: unknown;
  price?: unknown;
};

type OrderVariantGroup = {
  name?: unknown;
  options?: OrderVariantOption[];
};

// Customer shape is intentionally lenient on location: the storefront ships
// district/thana, while admin custom-order builder ships city/area. Both
// combinations are accepted and persisted as-is.
const customerSchema = z.object({
  name: z.string().min(1),
  phone: z.string().min(5),
  email: z.string().email().optional().or(z.literal("")),
  address: z.string().min(2),
  // Customer location is intentionally lenient: the storefront ships
  // district/thana, while the admin custom-order builder previously shipped
  // city/area. Both pairs are accepted and persisted so old admin orders
  // keep round-tripping correctly.
  district: z.string().optional(),
  thana: z.string().optional(),
  city: z.string().optional(),
  area: z.string().optional(),
});

const orderSchema = z.object({
  customer: customerSchema,
  items: z.array(lineSchema).min(1),
  shippingFee: z.number().min(0).default(0),
  discount: z.number().min(0).default(0),
  advance: z.number().min(0).default(0),
  paymentMethod: z.enum(["cod", "bkash", "nagad", "card", "manual"]).default("cod"),
  paymentType: z.enum(["full", "partial"]).nullable().optional(),
  paidAmount: z.number().min(0).optional(),
  dueAmount: z.number().min(0).optional(),
  senderNumber: z.string().nullable().optional(),
  source: z.enum(["storefront", "manual"]).default("storefront"),
  notes: z.string().optional(),
  couponCode: z.string().optional(),
  eventId: z.string().optional(),
  fbp: z.string().optional(),
  fbc: z.string().optional(),
  ttp: z.string().optional(),
  ttclid: z.string().optional(),
  clientUserAgent: z.string().optional(),
  clientIp: z.string().optional(),
});

type StockCountableLine = {
  productId?: unknown;
  custom?: unknown;
  quantity?: unknown;
  selectedVariants?: unknown;
};

type DiffableOrder = {
  customer?: Record<string, unknown>;
  items?: StockCountableLine[];
  subtotal?: number;
  shippingFee?: number;
  discount?: number;
  total?: number;
  paidAmount?: number;
  paymentMethod?: string;
  notes?: string;
};

function lineIdentity(line: Record<string, unknown>): string {
  if (line.custom === true || !line.productId) {
    return `custom:${String(line.title ?? "")}`;
  }
  return `${String(line.productId)}|${selectionKey(toSelection(line.selectedVariants))}`;
}

/**
 * Human-readable summary of an edit, stored on the order's editHistory so the
 * admin UI can show what actually changed rather than just "edited".
 */
function describeOrderChanges(before: DiffableOrder, after: DiffableOrder): string[] {
  const changes: string[] = [];

  const customerFields: Array<[string, string]> = [
    ["name", "Name"],
    ["phone", "Phone"],
    ["email", "Email"],
    ["address", "Address"],
    ["district", "District"],
    ["thana", "Thana"],
  ];
  for (const [field, label] of customerFields) {
    const from = String(before.customer?.[field] ?? "");
    const to = String(after.customer?.[field] ?? "");
    if (from !== to) changes.push(`${label}: ${from || "—"} → ${to || "—"}`);
  }

  const indexLines = (items: StockCountableLine[] = []) => {
    const map = new Map<string, { title: string; quantity: number; unitPrice: number }>();
    for (const raw of items) {
      const line = raw as Record<string, unknown>;
      const key = lineIdentity(line);
      const existing = map.get(key);
      const quantity = Number(line.quantity ?? 0);
      if (existing) {
        existing.quantity += quantity;
      } else {
        map.set(key, {
          title: String(line.title ?? "Item"),
          quantity,
          unitPrice: Number(line.unitPrice ?? 0),
        });
      }
    }
    return map;
  };
  const beforeLines = indexLines(before.items);
  const afterLines = indexLines(after.items);
  for (const [key, next] of afterLines) {
    const prev = beforeLines.get(key);
    if (!prev) {
      changes.push(`Added ${next.quantity} × ${next.title}`);
      continue;
    }
    if (prev.quantity !== next.quantity) {
      changes.push(`${next.title}: qty ${prev.quantity} → ${next.quantity}`);
    }
    if (prev.unitPrice !== next.unitPrice) {
      changes.push(`${next.title}: price ${prev.unitPrice} → ${next.unitPrice}`);
    }
  }
  for (const [key, prev] of beforeLines) {
    if (!afterLines.has(key)) changes.push(`Removed ${prev.quantity} × ${prev.title}`);
  }

  const numericFields: Array<[keyof DiffableOrder, string]> = [
    ["shippingFee", "Shipping"],
    ["discount", "Discount"],
    ["total", "Total"],
    ["paidAmount", "Paid"],
  ];
  for (const [field, label] of numericFields) {
    const from = Number(before[field] ?? 0);
    const to = Number(after[field] ?? 0);
    if (from !== to) changes.push(`${label}: ${from} → ${to}`);
  }

  if ((before.paymentMethod ?? "") !== (after.paymentMethod ?? "")) {
    changes.push(`Payment method: ${before.paymentMethod ?? "—"} → ${after.paymentMethod ?? "—"}`);
  }
  if ((before.notes ?? "") !== (after.notes ?? "")) changes.push("Notes updated");

  return changes;
}

function genOrderNumber(): string {
  const ymd = dhakaOrderDateKey().replace(/-/g, "");
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `GK-${ymd}-${rand}`;
}

/** What a shopper can pay with; "card" and "manual" are for orders staff type in. */
const SHOPPER_PAYMENTS = ["cod", "bkash", "nagad"];

router.post("/", async (req, res) => {
  const parsed = orderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;

  // Optional auth: if the request comes with a customer JWT we link the order
  // to the user so it shows up in /account reliably. Invalid/missing tokens
  // just produce a guest order.
  const jwtPayload = authPayloadFromRequest(req);
  const userId =
    jwtPayload?.sub && mongoose.isValidObjectId(jwtPayload.sub)
      ? new mongoose.Types.ObjectId(jwtPayload.sub)
      : undefined;

  const isManual = data.source === "manual";
  if (isManual && !(await userWithRole(req, ["admin", "staff"]))) {
    res.status(403).json({ error: "manual orders require admin access" });
    return;
  }
  if (!isManual && !SHOPPER_PAYMENTS.includes(data.paymentMethod)) {
    res.status(400).json({ error: "Choose cash on delivery, bKash or Nagad." });
    return;
  }

  // Never trust a price from the shopper's browser: every line is looked up and
  // priced from the live product, and a line that is no product is refused.
  // On an order staff type in, the price they typed stands.
  const productIds = data.items
    .map((l) => l.productId)
    .filter(
      (id): id is string => !!id && mongoose.isValidObjectId(id),
    );
  const products = productIds.length
    ? await ProductModel.find({ _id: { $in: productIds } })
        .select("title images price compareAtPrice freeDelivery isActive variants")
        .lean()
    : [];
  const productById = new Map(products.map((p) => [String(p._id), p]));

  let items: typeof data.items;
  try {
    items = data.items.map((line) => {
      const p = line.custom ? undefined : productById.get(line.productId ?? "");
      if (!isManual && (!p || p.isActive === false)) {
        throw new Error(`"${line.title}" is no longer available. Take it out of your bag to order.`);
      }
      if (!p) return line;
      const selectedVariants = line.selectedVariants ?? {};
      let unitPrice = getEffectivePrice(p);
      const variantSkus: string[] = [];

      if (Array.isArray(p.variants) && p.variants.length > 0) {
        for (const group of p.variants as OrderVariantGroup[]) {
          const groupName = String(group.name ?? "");
          const selectedValue = selectedVariants[groupName];
          if (!selectedValue) {
            throw new Error(`Please select ${groupName} for ${p.title}.`);
          }
          const option = (group.options ?? []).find(
            (candidate: OrderVariantOption) =>
              String(candidate.value) === selectedValue,
          );
          if (!option) {
            throw new Error(`Selected ${groupName} is not available for ${p.title}.`);
          }
          // The product's discount applies to an option's own price too.
          if (typeof option.price === "number") {
            unitPrice = getOptionEffectivePrice(p, option.price);
          }
          if (option.sku) variantSkus.push(String(option.sku));
        }
      }

      if (isManual) unitPrice = line.unitPrice;

      return {
        ...line,
        title: p.title ?? line.title,
        image: line.image ?? (Array.isArray(p.images) ? p.images[0] : undefined),
        unitPrice,
        variantPrice: unitPrice,
        variantSku: line.variantSku ?? (variantSkus.join(" / ") || undefined),
      };
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
    return;
  }

  const subtotal = items.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  let couponCode: string | undefined;
  let discount = isManual ? data.discount : 0;
  if (data.couponCode) {
    try {
      const coupon = await applyCoupon(data.couponCode, subtotal);
      couponCode = coupon.code;
      discount = coupon.discount;
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }
  }

  // Delivery charge is never trusted from the client: it's always derived
  // from the centralized delivery rules (free-delivery products / district).
  const deliveryDistrict = data.customer.district || data.customer.city;
  const deliveryItems = data.items.map((line) => {
    if (line.custom || !line.productId) return { freeDelivery: false };
    const p = productById.get(line.productId);
    return { freeDelivery: p?.freeDelivery === true };
  });
  const shippingFee = getOrderDeliveryCharge(deliveryItems, deliveryDistrict);

  const total = Math.max(0, subtotal + shippingFee - discount);
  const onlinePayment =
    data.paymentMethod === "bkash" || data.paymentMethod === "nagad";
  const paymentType = onlinePayment ? data.paymentType ?? "partial" : null;
  const paidAmount = onlinePayment
    ? paymentType === "full"
      ? total
      : Number(data.paidAmount ?? data.advance ?? 0)
    : // Only staff know of an advance on a cash order. Taking a shopper's word
      // for it would have the courier collect too little.
      isManual
      ? Number(data.advance ?? 0)
      : 0;
  const dueAmount = Math.max(0, total - paidAmount);
  const remaining = dueAmount;
  const eventId = data.eventId ?? newEventId();
  const orderNumber = genOrderNumber();

  if (onlinePayment) {
    const senderDigits = (data.senderNumber ?? "").replace(/\D/g, "");
    if (!/^01[3-9]\d{8}$/.test(senderDigits)) {
      res.status(400).json({ error: "Valid sender number is required." });
      return;
    }
    if (paymentType === "partial" && (paidAmount <= 0 || paidAmount >= total)) {
      res.status(400).json({ error: "Partial paid amount must be greater than 0 and less than total." });
      return;
    }
  }

  // Payment status follows the money. Online prepayments collected up front
  // settle to "paid"; COD / advance flows start "unpaid"/"partial" until the
  // admin marks them on the order detail page.
  const paymentStatus =
    paidAmount > 0 && paidAmount < total
      ? "partial"
      : paidAmount >= total && total > 0
        ? "paid"
        : "unpaid";

  const order = await OrderModel.create({
    orderNumber,
    customer: data.customer,
    items: await withUnitCosts(items),
    subtotal,
    shippingFee,
    discount,
    total,
    advance: paidAmount,
    remaining,
    paymentType,
    paidAmount,
    dueAmount,
    senderNumber: onlinePayment ? (data.senderNumber ?? "").replace(/\D/g, "") : null,
    paymentMethod: data.paymentMethod,
    paymentStatus,
    // New orders land as "confirmed" (not "pending") so they immediately show
    // up in the admin's actionable queue without a manual confirm step.
    status: "confirmed",
    source: data.source,
    notes: data.notes,
    couponCode,
    fbEventId: eventId,
    userId,
  });

  // The order is already placed: a problem here must not lose the sale.
  const stockUpdate = moveStock(orderStockLines(items, -1), {
    reason: "order",
    orderId: order._id,
    orderNumber,
  }).catch((err: unknown) => console.error(`Stock not taken for ${orderNumber}:`, err));

  const couponUpdate = couponCode
    ? CouponModel.findOneAndUpdate(
        { code: couponCode },
        { $inc: { redeemed: 1 } },
      ).catch(() => null)
    : null;

  await Promise.all([stockUpdate, couponUpdate]);

  // Tell the ad accounts. The shopper's browser sends the same eventId.
  const [firstName, ...rest] = data.customer.name.trim().split(/\s+/);
  const isStorefront = !isManual;
  // The checkout POST comes straight from the browser, so Origin is the storefront.
  const siteOrigin =
    (typeof req.headers.origin === "string" && req.headers.origin) ||
    "https://gamerskitbd.com";
  void sendShopEvent({
    name: "Purchase",
    id: eventId,
    fromWebsite: isStorefront,
    url: isStorefront ? `${siteOrigin}/checkout` : undefined,
    user: {
      email: data.customer.email || undefined,
      phone: data.customer.phone,
      firstName,
      lastName: rest.join(" ") || undefined,
      // Prefer the legacy `city` when present, else the storefront's `district`.
      city: data.customer.city ?? data.customer.district,
      // A stable per-customer id (not the order number, which is new
      // every time and so never matches anyone).
      externalId: userId ? String(userId) : data.customer.phone.replace(/\D/g, ""),
      fbp: data.fbp,
      fbc: data.fbc,
      ttp: data.ttp,
      ttclid: data.ttclid,
      // Storefront orders are POSTed by the shopper's browser, so the request
      // itself carries their IP/UA. Manual orders come from the admin, whose
      // IP must not be attributed to the customer.
      userAgent:
        data.clientUserAgent ?? (isStorefront ? req.headers["user-agent"] : undefined),
      ip:
        data.clientIp ??
        (isStorefront
          ? firstIp(req.headers["x-forwarded-for"]) ?? firstIp(req.ip)
          : undefined),
    },
    content: {
      value: total,
      ids: items.map((l) => l.productId ?? `custom-${l.title}`),
      items: items.map((l) => ({
        id: l.productId ?? `custom-${l.title}`,
        name: l.title,
        quantity: l.quantity,
        price: l.unitPrice,
      })),
      orderId: orderNumber,
    },
  });

  // This answers the shopper's browser: what the goods cost the shop stays here.
  const placed = order.toObject({ flattenMaps: true });
  for (const line of placed.items) delete line.unitCost;
  res.status(201).json({ order: placed, eventId });
});

router.get("/by-number/:orderNumber", async (req, res) => {
  const order = await OrderModel.findOne({ orderNumber: req.params.orderNumber })
    .select(PUBLIC_ORDER_FIELDS)
    .lean();
  if (!order) {
    res.status(404).json({ error: "not found" });
    return;
  }
  setPrivateNoStore(res);
  res.json({ order: toPublicOrder(order) });
});

/**
 * The public tracking field takes whatever the customer has to hand, so a
 * query is resolved in three passes: a Bangladeshi phone number (all of that
 * customer's recent orders), an order number, or a courier identifier printed
 * on the parcel.
 */
function phoneVariants(value: string): string[] | null {
  const digits = value.replace(/\D/g, "");
  const local = digits.length > 11 ? digits.slice(-11) : digits;
  if (!/^01[3-9]\d{8}$/.test(local)) return null;
  // Checkout stores the number exactly as it was typed, so match the local
  // form alongside the +88 / 88 variants instead of assuming one of them.
  return Array.from(new Set([value.trim(), local, `88${local}`, `+88${local}`]));
}

type TrackableOrder = { orderNumber?: string; customer?: { phone?: string } | null };

function trackQueryMatchesOrder(
  query: string,
  order: TrackableOrder & {
    courier?: { trackingCode?: string; consignmentId?: string; invoice?: string } | null;
  },
): boolean {
  const q = query.trim();
  if (!q) return false;
  const phones = phoneVariants(q);
  const phone = order.customer?.phone;
  if (phones && phone && phones.includes(phone)) return true;
  if (order.orderNumber && order.orderNumber.toUpperCase() === q.toUpperCase()) {
    return true;
  }
  const courier = order.courier;
  if (!courier) return false;
  return [courier.trackingCode, courier.consignmentId, courier.invoice].some(
    (value) => Boolean(value) && String(value) === q,
  );
}

router.get("/track", async (req, res) => {
  const q = String((req.query as Record<string, unknown>).q ?? "").trim();
  if (q.length < 4) {
    res
      .status(400)
      .json({ error: "Enter a phone number, order number or tracking code." });
    return;
  }

  const phones = phoneVariants(q);
  const orders = phones
    ? await OrderModel.find({ "customer.phone": { $in: phones } })
        .sort({ createdAt: -1 })
        .limit(10)
        .select(PUBLIC_ORDER_FIELDS)
        .lean()
    : await OrderModel.find({
        $or: [
          { orderNumber: q.toUpperCase() },
          { "courier.trackingCode": q },
          { "courier.consignmentId": q },
          { "courier.invoice": q },
        ],
      })
        .limit(5)
        .select(PUBLIC_ORDER_FIELDS)
        .lean();

  if (orders.length === 0) {
    res.status(404).json({ error: "not found" });
    return;
  }
  setPrivateNoStore(res);
  res.json({ orders: orders.map(toPublicOrder) });
});

/** Steadfast is a metered API; a snapshot this fresh is not worth another call. */
const COURIER_REFRESH_COOLDOWN_MS = 2 * 60_000;

const trackRefreshSchema = z.object({
  q: z.string().min(4).max(64),
  orderNumber: z.string().min(3).max(64),
});

/**
 * Customer-facing courier refresh. Same fetch-and-persist path as the admin
 * sync, but authorised by the identifier the customer already used to find the
 * order: an order number on its own must not let anyone poll a stranger's
 * parcel. Never fails the request — tracking still has to render when the
 * courier API is down, so problems come back as a reason on the stored order.
 */
router.post("/track/courier-refresh", async (req, res) => {
  const parsed = trackRefreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid tracking request." });
    return;
  }
  const { q, orderNumber } = parsed.data;
  const order = await OrderModel.findOne({
    orderNumber: orderNumber.trim().toUpperCase(),
  }).lean();
  if (!order || !trackQueryMatchesOrder(q, order)) {
    res.status(404).json({ error: "not found" });
    return;
  }

  setPrivateNoStore(res);
  const respond = async (refreshed: boolean, reason?: string) => {
    const fresh = await OrderModel.findById(order._id)
      .select(PUBLIC_ORDER_FIELDS)
      .lean();
    res.json({ order: fresh && toPublicOrder(fresh), refreshed, reason });
  };

  if (!hasCourierIdentifier(order)) {
    await respond(false, "not_dispatched");
    return;
  }
  const lastSync = order.courier?.updatedAt;
  if (lastSync && Date.now() - new Date(lastSync).getTime() < COURIER_REFRESH_COOLDOWN_MS) {
    await respond(false, "recent");
    return;
  }

  try {
    const response = await fetchCourierStatus(order);
    await persistCourierStatus(order, response);
    await respond(true);
  } catch {
    await respond(false, "unavailable");
  }
});

// Admin endpoints
router.get("/", adminRequired, async (req, res) => {
  setPrivateNoStore(res);
  const {
    from,
    to,
    status,
    source,
    productId,
    readyStock,
    courierProblem,
    sort,
    q,
    page = "1",
    limit = "30",
  } = req.query as Record<string, string>;
  // Everything except the status condition. The status filter counts are taken
  // from this, so a chip can say how many orders it would show rather than how
  // many match the status the list is already narrowed to.
  const baseFilter: Record<string, unknown> = {};
  if (source && source !== "all") baseFilter.source = source;

  // Several of the filters below constrain the same key, so they are collected
  // and combined with $and — assigning a key twice would silently drop the
  // first one.
  const conditions: Record<string, unknown>[] = [];

  // "Orders containing this product". Ignored unless it is a real ObjectId, so
  // a stale or hand-typed value degrades to "no product filter" rather than
  // throwing a cast error.
  if (productId && productId !== "all" && mongoose.isValidObjectId(productId)) {
    conditions.push({
      "items.productId": new mongoose.Types.ObjectId(productId),
    });
  }

  // Ready stock lives on the product, not the order, so resolve the flag to a
  // set of product ids first. "ready" means nothing in the order is waiting on
  // restock; "not_ready" means at least one line is.
  if (readyStock === "ready" || readyStock === "not_ready") {
    const notReady = await ProductModel.find({ readyStock: { $ne: true } })
      .select("_id")
      .lean();
    const notReadyIds = notReady.map((product) => product._id);
    conditions.push({
      "items.productId":
        readyStock === "ready" ? { $nin: notReadyIds } : { $in: notReadyIds },
    });
  }

  // Parcels the courier brought back that nobody has settled yet.
  if (courierProblem === "1") conditions.push(COURIER_PROBLEM_FILTER);

  if (conditions.length > 0) baseFilter.$and = conditions;
  const dateFilter = buildDhakaDateRangeFilter(from, to);
  if (dateFilter) baseFilter.createdAt = dateFilter;
  if (q) {
    const pattern = { $regex: escapeRegex(q.trim()), $options: "i" };
    baseFilter.$or = [
      { orderNumber: pattern },
      { "customer.name": pattern },
      { "customer.phone": pattern },
    ];
  }
  const filter =
    status && status !== "all" ? { ...baseFilter, status } : baseFilter;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.max(1, Math.min(Number(limit) || 30, 200));
  const skip = (pageNum - 1) * limitNum;
  const [items, total, statusGroups, courierProblems] = await Promise.all([
    OrderModel.find(filter)
      .sort(ORDER_SORTS[sort] ?? ORDER_SORTS.newest)
      .skip(skip)
      .limit(limitNum)
      .select("orderNumber customer items total dueAmount remaining paymentMethod source status statusChangedAt courier courierScore createdAt")
      .lean(),
    OrderModel.countDocuments(filter),
    OrderModel.aggregate<{ _id: string | null; count: number }>([
      { $match: baseFilter },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    // Whatever the list is filtered to: these always need someone.
    OrderModel.countDocuments(COURIER_PROBLEM_FILTER),
  ]);

  // Every current status is present even at zero, so the admin's filter chips
  // keep a stable width instead of appearing and disappearing. "all" counts
  // every matching order, including any still on a retired status.
  const statusCounts: Record<string, number> = { all: 0 };
  for (const value of ORDER_STATUSES) statusCounts[value] = 0;
  for (const group of statusGroups) {
    if (!group._id) continue;
    statusCounts[group._id] = group.count;
    statusCounts.all += group.count;
  }

  res.json({
    items,
    total,
    statusCounts,
    courierProblems,
    page: pageNum,
    limit: limitNum,
    totalPages: Math.ceil(total / limitNum),
  });
});

router.get("/:id", adminRequired, async (req, res) => {
  setPrivateNoStore(res);
  const order = await OrderModel.findById(req.params.id).lean();
  if (!order) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ order });
});

const orderPatchSchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  // null clears the override and hands the amount back to resolveCodAmount.
  courierCodAmount: z.number().min(0).nullable().optional(),
  paymentStatus: z
    .enum(["unpaid", "partial", "paid", "refunded"])
    .optional(),
  notes: z.string().optional(),
  // Where the items of a cancelled or returned order went.
  itemsBack: z.enum(["stock", "damaged"]).optional(),
});

/**
 * Where the items are after a status change. A cancelled order that never left
 * is back on the shelf by itself; a parcel that was sent has to be looked at.
 */
function nextItemsBack(
  order: { status: string; itemsBack?: ItemsBack | null; courier?: unknown },
  status: string,
  answer: ItemsBack | undefined,
): ItemsBack | null {
  const ended = (value: string) => NON_REVENUE_ORDER_STATUSES.includes(value as OrderStatus);
  if (!ended(status)) return null;
  if (answer) return answer;
  if (ended(order.status)) return order.itemsBack ?? null;
  return status === "cancelled" && !order.courier ? "stock" : "waiting";
}

router.patch("/:id", adminRequired, async (req, res) => {
  // Only allow patching a small allowlist of fields. Previously this route
  // forwarded the full request body to findByIdAndUpdate, which let an admin
  // overwrite arbitrary persisted state (totals, customer, line items, _id).
  const parsed = orderPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  // A status move is stamped and recorded. Read the current status first so
  // re-saving the same value is not logged as a change — the admin list fires
  // a PATCH on every select, including ones that land back where they were.
  const current = await OrderModel.findById(req.params.id)
    .select("status itemsBack items courier orderNumber")
    .lean();
  if (!current) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const nextStatus = parsed.data.status;
  const statusMoved = Boolean(nextStatus && nextStatus !== current.status);
  const changedAt = new Date();
  const { itemsBack: answer, ...fields } = parsed.data;
  const itemsBack = nextItemsBack(current, nextStatus ?? current.status, answer);
  if (answer && itemsBack !== answer) {
    res.status(400).json({ error: "Only a cancelled or returned order has items coming back." });
    return;
  }
  const itemsMoved = itemsBack !== (current.itemsBack ?? null);

  const set: Record<string, unknown> = {
    ...fields,
    ...(statusMoved ? { statusChangedAt: changedAt } : {}),
    ...(itemsMoved && itemsBack ? { itemsBack } : {}),
  };
  const updated = await OrderModel.findOneAndUpdate(
    {
      _id: req.params.id,
      // Two clicks at once must not put the same items back twice.
      ...(statusMoved || itemsMoved
        ? { status: current.status, itemsBack: current.itemsBack ?? null }
        : {}),
    },
    {
      // Every field here is optional, so a body that sets nothing must not
      // reach Mongo as an empty `$set` — that is a parse error, not a no-op.
      ...(Object.keys(set).length > 0 ? { $set: set } : {}),
      ...(itemsMoved && !itemsBack ? { $unset: { itemsBack: 1 } } : {}),
      ...(statusMoved
        ? {
            $push: {
              statusHistory: {
                at: changedAt,
                from: current.status,
                to: nextStatus,
                byEmail: req.user?.email,
                via: "admin",
              },
            },
          }
        : {}),
    },
    { new: true },
  ).lean();
  if (!updated) {
    res.status(409).json({ error: "This order was just changed. Reload and try again." });
    return;
  }
  if (itemsMoved) {
    await settleOrderItems(current, itemsBack, {
      reopened: itemsBack === null,
      status: updated.status,
      byEmail: req.user?.email,
    });
  }
  res.json({ order: updated });
});

// Full order edit. Unlike PATCH (a narrow status/notes allowlist) this replaces
// the customer, line items and money fields, then recomputes the derived totals
// server-side. Admin-authored prices are trusted here: an edit is a correction
// tool, so unlike POST / the catalog price does NOT overwrite what was typed.
const orderEditSchema = z.object({
  customer: customerSchema,
  items: z.array(lineSchema).min(1),
  shippingFee: z.number().min(0),
  discount: z.number().min(0),
  paidAmount: z.number().min(0).default(0),
  paymentMethod: z.enum(["cod", "bkash", "nagad", "card", "manual"]),
  paymentType: z.enum(["full", "partial"]).nullable().optional(),
  senderNumber: z.string().nullable().optional(),
  notes: z.string().optional(),
});

const UNEDITABLE_STATUSES = new Set([
  "delivered",
  "returned",
  "cancelled",
  "refunded",
]);

router.put("/:id", adminRequired, async (req, res) => {
  const parsed = orderEditSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const data = parsed.data;

  const existing = await OrderModel.findById(req.params.id).lean();
  if (!existing) {
    res.status(404).json({ error: "not found" });
    return;
  }

  // Edit lock: once the consignment is with Steadfast, editing here would make
  // the order and the courier's copy silently diverge. Terminal orders are
  // frozen because their stock and revenue have already been accounted for.
  if (existing.courier) {
    res.status(409).json({
      error:
        "This order has already been sent to the courier and can no longer be edited.",
    });
    return;
  }
  if (UNEDITABLE_STATUSES.has(existing.status)) {
    res.status(409).json({
      error: `A ${existing.status} order can no longer be edited.`,
    });
    return;
  }

  const items = data.items.map((line) => ({
    ...line,
    productId:
      line.productId && mongoose.isValidObjectId(line.productId)
        ? line.productId
        : undefined,
    custom: line.custom ?? false,
  }));

  const subtotal = items.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const total = Math.max(0, subtotal + data.shippingFee - data.discount);

  const onlinePayment =
    data.paymentMethod === "bkash" || data.paymentMethod === "nagad";
  const paymentType = onlinePayment ? data.paymentType ?? "partial" : null;
  const paidAmount =
    onlinePayment && paymentType === "full" ? total : data.paidAmount;
  const dueAmount = Math.max(0, total - paidAmount);

  let senderNumber: string | null = null;
  if (onlinePayment) {
    const senderDigits = (data.senderNumber ?? "").replace(/\D/g, "");
    if (!/^01[3-9]\d{8}$/.test(senderDigits)) {
      res.status(400).json({ error: "Valid sender number is required." });
      return;
    }
    if (paymentType === "partial" && (paidAmount <= 0 || paidAmount >= total)) {
      res.status(400).json({
        error: "Partial paid amount must be greater than 0 and less than total.",
      });
      return;
    }
    senderNumber = senderDigits;
  }

  // A manually refunded order stays refunded — the money already left, so the
  // recomputed paid/due figures must not silently flip it back.
  const paymentStatus =
    existing.paymentStatus === "refunded"
      ? "refunded"
      : paidAmount > 0 && paidAmount < total
        ? "partial"
        : paidAmount >= total && total > 0
          ? "paid"
          : "unpaid";

  const notes = data.notes ?? "";
  const changes = describeOrderChanges(existing, {
    customer: data.customer,
    items,
    subtotal,
    shippingFee: data.shippingFee,
    discount: data.discount,
    total,
    paidAmount,
    paymentMethod: data.paymentMethod,
    notes,
  });

  const editorId =
    req.user?.sub && mongoose.isValidObjectId(req.user.sub)
      ? new mongoose.Types.ObjectId(req.user.sub)
      : undefined;

  const updated = await OrderModel.findByIdAndUpdate(
    req.params.id,
    {
      $set: {
        customer: data.customer,
        items: await withUnitCosts(items, existing.items),
        subtotal,
        shippingFee: data.shippingFee,
        discount: data.discount,
        total,
        advance: paidAmount,
        remaining: dueAmount,
        paymentType,
        paidAmount,
        dueAmount,
        senderNumber,
        paymentMethod: data.paymentMethod,
        paymentStatus,
        notes,
      },
      $push: {
        editHistory: {
          at: new Date(),
          byId: editorId,
          byEmail: req.user?.email,
          changes: changes.length > 0 ? changes : ["Saved with no field changes"],
        },
      },
    },
    { new: true },
  ).lean();

  if (!updated) {
    res.status(404).json({ error: "not found" });
    return;
  }

  await moveStock(
    [...orderStockLines(existing.items ?? [], 1), ...orderStockLines(items, -1)],
    {
      reason: "order_edit",
      orderId: existing._id,
      orderNumber: existing.orderNumber,
      byEmail: req.user?.email,
    },
  );

  res.json({ order: updated });
});

export default router;
