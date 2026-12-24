// Shared types & constants for the GK Shop storefront/admin frontend.
// Kept in the web app so it can build on its own. Keep in step with the API.

// Ordered along the real COD lifecycle so the admin status dropdown reads top
// to bottom as the order progresses. New orders arrive as "confirmed"; the
// "called_*" pair is the phone verification step; "waiting_stock" parks an
// order that cannot be packed until the item is back on the shelf; "exchange"
// is a replacement parcel going back out; "returned" is the courier bringing
// one back.
export const ORDER_STATUSES = [
  "confirmed",
  "called_confirmed",
  "called_no_answer",
  "waiting_stock",
  "exchange",
  "delivered",
  "returned",
  "cancelled",
  "refunded",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * Display labels for order statuses. The stored values are snake_case, so every
 * admin surface renders through this map rather than printing the raw enum.
 */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  confirmed: "Confirmed",
  called_confirmed: "Called & confirmed",
  called_no_answer: "Called & no answer",
  waiting_stock: "Waiting on stock",
  exchange: "Exchange",
  delivered: "Delivered",
  returned: "Returned",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

export type OrderStatusTone =
  | "neutral"
  | "success"
  | "warning"
  | "info"
  | "danger"
  | "accent";

/** Badge tone per status, shared by the order list and the order detail page. */
export const ORDER_STATUS_TONES: Record<OrderStatus, OrderStatusTone> = {
  confirmed: "info",
  called_confirmed: "info",
  called_no_answer: "warning",
  // Parked, not in trouble: the order is fine, the shelf is not.
  waiting_stock: "warning",
  // Its own colour: an exchange is neither in trouble nor progressing normally,
  // and it is the one status that changes what the courier collects.
  exchange: "accent",
  delivered: "success",
  returned: "danger",
  cancelled: "danger",
  refunded: "danger",
};

/**
 * Sort options accepted by the admin order list endpoint. Values must match the
 * ORDER_SORTS keys in apps/api/src/routes/orders.ts.
 */
export const ORDER_SORT_OPTIONS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "total_desc", label: "Order value: high to low" },
  { value: "total_asc", label: "Order value: low to high" },
] as const;

export type OrderListSort = (typeof ORDER_SORT_OPTIONS)[number]["value"];

/**
 * Ready-stock segmentation for the admin order list. "ready" is an order whose
 * every catalogue line is on the shelf; "not_ready" has at least one line
 * waiting on restock.
 *
 * Deliberately not worded "waiting on stock": that is now an order status, and
 * this filter asks a different question — it reads the product's ready-stock
 * flag, not what the order has been set to.
 */
export const ORDER_STOCK_OPTIONS = [
  { value: "all", label: "Any stock" },
  { value: "ready", label: "Ready stock only" },
  { value: "not_ready", label: "Has a not-ready item" },
] as const;

export type OrderStockFilter = (typeof ORDER_STOCK_OPTIONS)[number]["value"];

/**
 * What the courier will be asked to collect. Mirrors resolveCodAmount in
 * apps/api/src/services/steadfast.service.ts — the API is authoritative, this
 * is for showing the admin the number before they send.
 */
export function resolveCourierCodAmount(order: {
  courierCodAmount?: number | null;
  status: OrderStatus;
  dueAmount?: number;
  remaining?: number;
  total: number;
}): number {
  if (order.courierCodAmount !== null && order.courierCodAmount !== undefined) {
    return Math.max(0, order.courierCodAmount);
  }
  if (order.status === "exchange") return 0;
  return Math.max(0, order.dueAmount ?? order.remaining ?? order.total);
}

/** Statuses an order can no longer move on from. */
export const TERMINAL_ORDER_STATUSES: OrderStatus[] = [
  "delivered",
  "returned",
  "cancelled",
  "refunded",
];

export const PAYMENT_METHODS = ["cod", "bkash", "nagad", "card", "manual"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ["unpaid", "partial", "paid", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface ProductVariant {
  name: string;
  options: ProductVariantOption[];
}

export interface ProductVariantOption {
  value: string;
  stock: number;
  sku?: string;
  price?: number;
  /** Optional swatch photo, normally one of the product's own images. */
  image?: string;
}

export interface Product {
  _id: string;
  slug: string;
  title: string;
  description: string;
  /** Category id or, for legacy data, its slug. */
  category: string;
  /** Its name in addresses; `category` is the database id. */
  categorySlug?: string;
  price: number;
  /** The lower price customers pay. Null or 0: no discount. */
  compareAtPrice?: number | null;
  freeDelivery?: boolean;
  sizeChartUrl?: string;
  cost?: number;
  /** Buying / wholesale price per unit, used for gross profit calculations. */
  buyingPrice?: number;
  stock: number;
  /**
   * Admin-only fulfilment flag: is this on the shelf and shippable today? The
   * public product endpoints never return it, so it is absent on storefront
   * reads even though it is always present on admin reads.
   */
  readyStock?: boolean;
  images: string[];
  variants?: ProductVariant[];
  /** Admin-only: ids of the products offered alongside this one. */
  addOns?: string[];
  /**
   * Storefront visibility. Absent on products created before the flag existed,
   * which counts as active — read it as `isActive !== false`, never as `true`.
   */
  isActive?: boolean;
  isFeatured?: boolean;
  isBestSelling?: boolean;
  isNewArrival?: boolean;
  /** Legacy homepage flag kept for older products. Prefer isFeatured. */
  featured?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrderLineItem {
  productId?: string; // optional for custom line items
  title: string;
  image?: string;
  unitPrice: number;
  quantity: number;
  selectedVariants?: Record<string, string>;
  variantSku?: string;
  variantPrice?: number;
  custom?: boolean; // true for ad-hoc line items added by admin
  note?: string;
}

export interface OrderCustomer {
  name: string;
  phone: string;
  email?: string;
  address?: string;
  shippingAddress?: string;
  deliveryAddress?: string;
  location?: string;
  customerAddress?: string;
  /** Legacy / admin custom-order field. */
  city?: string;
  /** Legacy / admin custom-order field. */
  area?: string;
  /** Storefront checkout writes this. */
  district?: string;
  /** Storefront checkout writes this. */
  thana?: string;
}

export interface OrderEditEntry {
  at: string;
  byId?: string;
  byEmail?: string;
  changes: string[];
}

/** One move along the order's status trail, oldest first. */
export interface OrderStatusEntry {
  at: string;
  from?: OrderStatus;
  to: OrderStatus;
  byEmail?: string;
  /** "admin" for a human change, "courier" for the automatic delivered flip. */
  via?: "admin" | "courier";
}

/** Payload accepted by the admin order-edit endpoint (PUT /api/orders/:id). */
export interface OrderEditPayload {
  customer: OrderCustomer;
  items: OrderLineItem[];
  shippingFee: number;
  discount: number;
  paidAmount: number;
  paymentMethod: PaymentMethod;
  paymentType?: "full" | "partial" | null;
  senderNumber?: string | null;
  notes?: string;
}

export interface CourierScore {
  phone?: string;
  /** Share of parcels delivered, 0 to 100. Absent for a brand-new number. */
  deliveryRatio?: number;
  /** Text, because Steadfast may send a range such as "10-50". */
  parcels?: string;
  delivered?: string;
  cancelled?: string;
  /** Complaints from other sellers. */
  reports?: number;
  level?: string;
  checkedAt?: string;
}

export interface CustomerCheck {
  /** This customer's other orders with the shop. */
  history: { orders: number; delivered: number; failed: number };
  score: CourierScore | null;
}

export interface CourierPayout {
  id: string;
  amount?: number;
  status?: string;
  paidAt?: string;
  checked: boolean;
  parcels?: number;
  problems?: number;
}

export interface CourierPayoutParcel {
  consignmentId?: string;
  invoice?: string;
  status?: string;
  cod?: number;
  charge?: number;
  orderId?: string;
  orderNumber?: string;
  customerName?: string;
  asked?: number;
  problem?: "no_order" | "short";
}

/** The admin's Claude page: what is connected and what it changed. */
export interface ConnectorOverview {
  address: string;
  connections: Array<{
    _id: string;
    name: string;
    adminEmail: string;
    access: "full" | "view";
    connectedAt: string;
    lastUsedAt: string | null;
  }>;
  actions: Array<{ _id: string; at: string; adminEmail?: string; summary: string; ok: boolean }>;
}

export interface UnpaidParcels {
  items: Array<{
    _id: string;
    orderNumber: string;
    customerName?: string;
    amount: number;
    deliveredAt: string;
  }>;
  total: number;
}

export interface Order {
  _id: string;
  orderNumber: string;
  customer: OrderCustomer;
  shippingAddress?: string;
  deliveryAddress?: string;
  location?: string;
  customerAddress?: string;
  items: OrderLineItem[];
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  advance: number;
  remaining: number;
  paymentType?: "full" | "partial" | null;
  paidAmount?: number;
  dueAmount?: number;
  senderNumber?: string | null;
  /**
   * Explicit amount for the courier to collect, overriding the computed due.
   * Null means "work it out" — an exchange then collects nothing.
   */
  courierCodAmount?: number | null;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  /**
   * When `status` last moved. Absent on orders that have not been touched since
   * the field was added — fall back to createdAt rather than showing nothing.
   */
  statusChangedAt?: string;
  /** Append-only status trail, oldest first. Only sent on the detail endpoint. */
  statusHistory?: OrderStatusEntry[];
  /**
   * Where the items of a cancelled or returned order went; "waiting" until
   * someone says. Absent while the order is going ahead.
   */
  itemsBack?: "waiting" | "stock" | "damaged";
  source: "storefront" | "manual"; // manual = admin-created custom order
  notes?: string;
  courier?: {
    provider?: string;
    invoice?: string;
    consignmentId?: string;
    trackingCode?: string;
    status?: string;
    deliveryStatus?: string;
    courierStatus?: string;
    response?: unknown;
    error?: string;
    createdAt?: string;
    updatedAt?: string;
    /** The cash amount the parcel was sent with. */
    codAmount?: number;
    /** What Steadfast reports: cash on the parcel now, and its own fee. */
    collectedAmount?: number;
    deliveryCharge?: number;
    /** Steadfast's running commentary, oldest first. */
    events?: Array<{ at: string; message?: string; status?: string }>;
    returnRequest?: {
      id?: string;
      status?: string;
      reason?: string;
      createdAt?: string;
    };
    /** The Steadfast payout this parcel's money arrived in. */
    payoutId?: string;
    payoutAt?: string;
    payoutAmount?: number;
  } | null;
  /** Steadfast's delivery record for this phone number, once looked up. */
  courierScore?: CourierScore;
  fbEventId?: string;
  /** Coupon the customer checked out with, when one was used. */
  couponCode?: string;
  /** Append-only trail of admin edits, newest last. */
  editHistory?: OrderEditEntry[];
  /** Set when a signed-in customer placed the order. */
  userId?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * An order as customers see it: no phone, address, notes or payment details,
 * and a masked name. The API builds it in lib/public-order.ts.
 */
export type PublicOrder = Pick<
  Order,
  | "_id"
  | "orderNumber"
  | "subtotal"
  | "shippingFee"
  | "discount"
  | "total"
  | "dueAmount"
  | "status"
  | "createdAt"
  | "updatedAt"
> & {
  customer: { name: string; district?: string };
  items: Pick<
    OrderLineItem,
    "title" | "image" | "unitPrice" | "quantity" | "selectedVariants" | "custom"
  >[];
  courier?: Pick<
    NonNullable<Order["courier"]>,
    "provider" | "invoice" | "consignmentId" | "trackingCode" | "status" | "updatedAt"
  >;
};

// What shoppers do, by Meta's names for it
export type FbEventName =
  | "PageView"
  | "ViewContent"
  | "AddToCart"
  | "RemoveFromCart"
  | "InitiateCheckout"
  | "AddPaymentInfo"
  | "Purchase"
  | "Lead"
  | "CompleteRegistration"
  | "Search";

export interface FbDataLayerItem {
  id: string;
  name: string;
  category?: string;
  price: number;
  quantity: number;
  brand?: string;
}

/** With a token it also takes events from our server. */
export interface MarketingPixel {
  pixelId: string;
  hasToken: boolean;
  lastSent: { at: string; ok: boolean; message?: string } | null;
}

/** Admin → Marketing. */
export interface MarketingSettings {
  facebook: { isOn: boolean; pixels: MarketingPixel[] };
  google: { isOn: boolean; adsId: string; purchaseLabel: string; analyticsId: string };
  tiktok: { isOn: boolean; pixels: MarketingPixel[] };
}

export type UserRole = "customer" | "staff" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  name?: string;
  phone?: string;
  /** False for an account made through Google or Facebook with no password yet. */
  hasPassword?: boolean;
}

export interface AdminUserSummary {
  _id: string;
  email: string;
  name?: string;
  phone?: string;
  role: UserRole;
  createdAt: string;
}

export interface AdminCustomer {
  _id: string;
  name: string;
  phone?: string;
  email?: string;
  city?: string;
  orders: number;
  revenue: number;
  lastOrderAt: string;
}

export interface Coupon {
  _id: string;
  code: string;
  type: "percent" | "fixed";
  value: number;
  minOrder?: number;
  maxRedemptions?: number;
  redeemed: number;
  startsAt?: string | null;
  endsAt?: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type NotificationType = "order" | "low_stock" | "signup";

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  href?: string;
  at: string;
}

export type ExpenseType =
  | "ads"
  | "salary"
  | "packaging"
  | "delivery"
  | "bills"
  | "other"
  | "stock"
  | "owner";

export interface ExpenseInput {
  type: ExpenseType;
  amount: number;
  /** The Dhaka day it was spent, YYYY-MM-DD. */
  day: string;
  note: string;
}

export interface Expense extends ExpenseInput {
  _id: string;
  /** Written by the shop from a monthly expense. */
  monthly?: boolean;
}

export interface MonthlyExpense {
  _id: string;
  type: ExpenseType;
  amount: number;
  note: string;
  dayOfMonth: number;
  /** YYYY-MM. */
  nextMonth: string;
}

export interface TypeTotal {
  type: ExpenseType;
  total: number;
}

/** Accounting for a period: money counts on the day it arrived. */
export interface Accounts {
  moneyIn: { fromSteadfast: number; paidDirectlyByCustomers: number; total: number };
  steadfast: { payouts: number; cashCollected: number; parcelsToLookAt: number };
  costOfGoods: number;
  damagedCost: number;
  expenses: TypeTotal[];
  expensesTotal: number;
  /** Stock bought and money taken home: spent, but it does not lower the profit. */
  notCosts: TypeTotal[];
  profit: number;
  productsWithoutBuyingPrice: string[];
  /** Empty unless the period spans several months. */
  months: Array<{ month: string; moneyIn: number; goods: number; expenses: number; profit: number }>;
  entries: Expense[];
  monthly: MonthlyExpense[];
  /** Totals once typed in for a whole year, which its months may already hold. */
  undecided: Array<{ _id: string; from: string; to: string; total: number }>;
}

export interface MoneyRow {
  name: string;
  amount: number;
}

export interface MoneyNow {
  count: { accounts: MoneyRow[]; owed: MoneyRow[]; createdAt: string } | null;
  sinceCount: { moneyIn: number; moneyOut: number } | null;
  deliveredNotPaid: { parcels: number; amount: number };
  outForDelivery: { parcels: number; amount: number };
  stock: { value: number; units: number; withoutBuyingPrice: number };
}
