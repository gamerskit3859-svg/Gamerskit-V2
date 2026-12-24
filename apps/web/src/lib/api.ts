/**
 * Thin wrappers around the backend REST API. Both the storefront (Server
 * Components) and admin (Client Components) use these helpers.
 */
import type {
  AdminCustomer,
  AdminUserSummary,
  AuthUser,
  Coupon,
  CourierPayout,
  CourierPayoutParcel,
  CustomerCheck,
  NotificationItem,
  Order,
  OrderEditPayload,
  OrderListSort,
  OrderStockFilter,
  Product,
  PublicOrder,
  ConnectorOverview,
  MarketingSettings,
  Accounts,
  Expense,
  ExpenseInput,
  MoneyNow,
  MoneyRow,
  MonthlyExpense,
  UnpaidParcels,
  UserRole,
} from "@/types/shared";

const AUTH_TOKEN_STORAGE_KEY = "gk_auth_token";

function storedAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
}

/**
 * Resolve the API base URL. In local development, default to the local API.
 * On Vercel, never return localhost or throw during module import; an import
 * time error crashes every server-rendered route before page-level fallbacks
 * can run.
 */
function resolveApiBase(): string {
  // Server-side (SSR/RSC): INTERNAL_API_URL lets the Next.js container talk
  // directly to the API service over the Docker-internal network instead of
  // routing through nginx on `localhost` (which is unreachable inside the container).
  if (typeof window === "undefined" && process.env.INTERNAL_API_URL) {
    return process.env.INTERNAL_API_URL.trim().replace(/\/+$/, "");
  }

  const candidates = [
    process.env.NEXT_PUBLIC_API_URL ?? "",
    process.env.NEXT_PUBLIC_API_BASE_URL ?? "",
    process.env.API_URL ?? "",
  ]
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const isVercelProd =
    process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview";
  const isDeployedBrowser =
    typeof window !== "undefined" &&
    !["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
  const isLocalhost = (value: string) =>
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(value);

  if (isVercelProd || isDeployedBrowser) {
    return (
      candidates.find((value) => !isLocalhost(value)) || "https://gamerskit-backend.vercel.app"
    );
  }

  return candidates[0] || "http://localhost:4000";
}

export const API_BASE = resolveApiBase();

/** The product list's rows: everything but the long description. */
export type StockProduct = Omit<Product, "description">;

/** One countable thing: a product, or one option of it. */
export interface StockUnitRef {
  productId: string;
  /** The option by group name, e.g. { Size: "M" }. */
  selected?: Record<string, string>;
}

/** Units per product id, and per option as "Size|M". */
export type UnitTally = Record<string, { total: number; options: Record<string, number> }>;

export interface StockBoard {
  items: StockProduct[];
  /** Ordered in the last 30 days, cancelled and returned orders left out. */
  sold: UnitTally;
  /** Ordered but not handed to the courier yet. */
  notSent: UnitTally;
  /** Orders that came back and nobody has said where the items went. */
  returns: Array<
    Pick<Order, "_id" | "orderNumber" | "status" | "items"> & { customer?: { name?: string } }
  >;
}

export interface StockMove {
  _id: string;
  productId: string;
  title: string;
  option: string;
  change: number;
  after: number;
  reason: string;
  note?: string;
  orderId?: string;
  orderNumber?: string;
  unitCost?: number;
  byEmail?: string;
  createdAt: string;
}

export interface CategoryItem {
  _id: string;
  slug: string;
  name: string;
  description: string;
  image: string;
  icon: string;
  parentId: string | null;
  featured: boolean;
  order: number;
  active: boolean;
  productCount: number;
  /** Admin-only: ids of the products offered with everything in here. */
  addOns?: string[];
  createdAt: string;
  updatedAt: string;
  subcategories?: CategoryItem[];
}

export interface HeroImageItem {
  _id: string;
  imageUrl: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  publicId: string;
  order: number;
  isActive: boolean;
  title: string;
  subtitle: string;
  link: string;
  createdAt?: string;
  updatedAt?: string;
}

export const CONTACT_CHANNEL_TYPES = [
  "whatsapp",
  "messenger",
  "telegram",
  "instagram",
  "phone",
  "email",
  "custom",
] as const;

export type ContactChannelType = (typeof CONTACT_CHANNEL_TYPES)[number];

/** What the storefront widget receives: a ready-to-open href, no raw handle. */
export interface ContactChannel {
  _id: string;
  type: ContactChannelType;
  label: string;
  description: string;
  href: string;
}

/** What the admin editor receives: the raw handle it has to round-trip. */
export interface ContactChannelAdmin {
  _id: string;
  type: ContactChannelType;
  label: string;
  description: string;
  value: string;
  order: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type ContactChannelInput = {
  type: ContactChannelType;
  label: string;
  description?: string;
  value: string;
  order?: number;
  isActive?: boolean;
};

export type OfferPosition =
  | "after-categories"
  | "after-featured"
  | "after-tiles"
  | "after-new-arrivals"
  | "after-best-sellers";

/** A horizontal offer banner. Banners saved before links existed lack the optional parts. */
export interface OfferBannerItem {
  _id: string;
  imageUrl: string;
  publicId: string;
  mobileImageUrl?: string;
  mobilePublicId?: string;
  title?: string;
  link?: string;
  order: number;
  isActive: boolean;
}

export type OfferBannerInput = Omit<OfferBannerItem, "_id" | "order" | "isActive"> & {
  isActive?: boolean;
};

export type PopupFrequency = "always" | "visit" | "day" | "week";

export interface PopupBannerSettings {
  isActive: boolean;
  imageUrl: string;
  publicId: string;
  title: string;
  link: string;
  delaySeconds: number;
  frequency: PopupFrequency;
}

export interface HomeMedia {
  offers: OfferBannerItem[];
  offerPosition: OfferPosition;
  /** Null on the storefront while the popup is off. */
  popup: PopupBannerSettings | null;
}

/** Portfolio CMS (hidden /admin/gooblique section). */
export interface GoobliqueHero {
  title: string;
  subtitle: string;
  media: { type: "image" | "video"; url: string } | null;
}

export interface DemoVideoItem {
  _id: string;
  title: string;
  video: {
    url: string;
    key: string;
  };
  orientation: "portrait" | "landscape";
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface SteadfastStatusResponse {
  item: unknown;
  /** The order as persisted after the sync. */
  order: Order;
  /** Normalized Steadfast delivery state, when the response carried one. */
  deliveryStatus?: string;
}

export interface SteadfastBulkSyncResponse {
  orders: Order[];
  successful: number;
  failed: number;
  skipped: number;
  failures: Array<{ orderId: string; orderNumber?: string; error: string }>;
}

type ProductListParams = {
  category?: string;
  q?: string;
  featured?: boolean;
  isFeatured?: boolean;
  bestSelling?: boolean;
  isBestSelling?: boolean;
  newArrival?: boolean;
  isNewArrival?: boolean;
  page?: number;
  limit?: number;
};

/** What the shop page may ask for on top; the API ignores any other sort. */
type ShopProductListParams = ProductListParams & {
  sort?: "latest" | "price_asc" | "price_desc";
  onSale?: boolean;
  freeDelivery?: boolean;
};

async function request<T>(
  path: string,
  init?: RequestInit & {
    token?: string;
    next?: { revalidate?: number };
    timeoutMs?: number;
  },
): Promise<T> {
  const headers = new Headers(init?.headers);
  // Multipart uploads must keep the browser-generated content-type, which
  // carries the boundary — setting it by hand makes the body unparseable.
  if (!(init?.body instanceof FormData)) {
    headers.set("content-type", "application/json");
  }
  const authToken = init?.token && init.token !== "cookie-session" ? init.token : storedAuthToken();
  if (authToken && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${authToken}`);
  }
  const cache = init?.cache ?? "no-store";
  const timeoutMs = init?.timeoutMs ?? 12_000;
  const controller = !init?.signal && timeoutMs > 0 ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      cache,
      credentials: "include",
      signal: init?.signal ?? controller?.signal,
    });
  } catch (cause) {
    const err = new Error(
      `[api] ${init?.method ?? "GET"} ${path} failed. Is the API running at ${API_BASE}?`,
    ) as Error & { cause?: unknown };
    err.cause = cause;
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // A proxy's own error page, for one, is not JSON.
    }
    const message = `[api] ${init?.method ?? "GET"} ${path} → ${res.status}`;
    if (process.env.NODE_ENV !== "production") {
      console.error(message, body);
    }
    const err = new Error(message) as Error & { status?: number; body?: unknown };
    err.status = res.status;
    err.body = body;
    throw err;
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** The reason the server gave for refusing, in words a shopper can read. */
export function apiErrorMessage(err: unknown): string {
  const { status, body } = err as { status?: number; body?: { error?: unknown } | null };
  if (typeof body?.error === "string") return body.error;
  // What the server's form check says, field by field: the first one will do.
  if (body?.error && typeof body.error === "object") {
    const { formErrors = [], fieldErrors = {} } = body.error as {
      formErrors?: string[];
      fieldErrors?: Record<string, string[] | undefined>;
    };
    const [field, messages] = Object.entries(fieldErrors)[0] ?? [];
    const first = formErrors[0] ?? (messages?.[0] && `${field}: ${messages[0]}`);
    if (first) return first;
  }
  return status
    ? "Something went wrong on our side. Please try again."
    : "We couldn’t reach the shop. Check your connection and try again.";
}

/** A 100MB video on a slow uplink needs far longer than the 12s default. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

const qs = (params: Record<string, unknown>) => {
  const u = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== "" && v !== null) u.set(k, String(v));
  });
  const s = u.toString();
  return s ? `?${s}` : "";
};

export const api = {
  // === Public ===
  listProducts: (params: ShopProductListParams = {}) =>
    request<{
      items: Product[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      hasMore: boolean;
    }>(`/api/products${qs(params)}`, {
      cache: "no-store",
    }),
  listProductsFresh: (params: ProductListParams = {}) =>
    request<{
      items: Product[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      hasMore: boolean;
    }>(`/api/products${qs(params)}`, { cache: "no-store" }),
  /** What to offer with these products; never one of the products themselves. */
  listAddOns: (productIds: string[]) =>
    request<{ items: Product[] }>(`/api/products/add-ons${qs({ ids: productIds.join(",") })}`, {
      cache: "no-store",
    }),
  getProduct: (slug: string) =>
    request<{ item: Product }>(`/api/products/${slug}`, {
      cache: "no-store",
    }),
  listCategories: () =>
    request<{ items: CategoryItem[] }>(`/api/categories`, {
      cache: "no-store",
      timeoutMs: 8_000,
    }),
  listCategoriesFresh: () =>
    request<{ items: CategoryItem[] }>(`/api/categories`, {
      cache: "no-store",
      timeoutMs: 8_000,
    }),
  getCategory: (idOrSlug: string) =>
    request<{ item: CategoryItem }>(`/api/categories/${idOrSlug}`, {
      cache: "no-store",
    }),
  getCategoryFresh: (idOrSlug: string) =>
    request<{ item: CategoryItem }>(`/api/categories/${idOrSlug}`, {
      cache: "no-store",
      timeoutMs: 8_000,
    }),
  createOrder: (body: unknown, token?: string) =>
    request<{ order: Order; eventId: string }>(`/api/orders`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  getOrder: (orderNumber: string) =>
    request<{ order: PublicOrder }>(`/api/orders/by-number/${orderNumber}`, {
      cache: "no-store",
    }),
  /** Public tracking lookup: phone number, order number or courier code. */
  trackOrders: (q: string) =>
    request<{ orders: PublicOrder[] }>(`/api/orders/track${qs({ q })}`, {
      cache: "no-store",
    }),
  /** Pulls the live courier status for one order the customer just looked up. */
  refreshCourierStatus: (payload: { q: string; orderNumber: string }) =>
    request<{
      order: PublicOrder | null;
      refreshed: boolean;
      reason?: "not_dispatched" | "recent" | "unavailable";
    }>(`/api/orders/track/courier-refresh`, {
      method: "POST",
      body: JSON.stringify(payload),
      cache: "no-store",
    }),
  validateCoupon: (code: string, subtotal: number) =>
    request<{
      coupon: { code: string; type: "percent" | "fixed"; value: number; discount: number };
    }>(`/api/coupons/validate`, { method: "POST", body: JSON.stringify({ code, subtotal }) }),

  // === Customer auth ===
  register: (body: { email: string; password: string; name?: string; phone?: string }) =>
    request<{ token: string; user: AuthUser }>(`/api/auth/register`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  login: (email: string, password: string) =>
    request<{ token: string; user: AuthUser }>(`/api/auth/login`, {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  loginGoogle: (accessToken: string) =>
    request<{ token: string; user: AuthUser }>(`/api/auth/oauth/google`, {
      method: "POST",
      body: JSON.stringify({ accessToken }),
      timeoutMs: 25_000,
    }),
  me: (token?: string | null) => {
    void token;
    return request<{ user: AuthUser }>(`/api/auth/me`, { cache: "no-store" });
  },
  logout: () => request<void>(`/api/auth/logout`, { method: "POST" }),
  /** Your own name, phone and email. A new email needs `currentPassword`. */
  updateProfile: (body: {
    name?: string;
    phone?: string;
    email?: string;
    currentPassword?: string;
  }) =>
    request<{ token: string; user: AuthUser }>(`/api/auth/me`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  changePassword: (body: { currentPassword?: string; newPassword: string }) =>
    request<{ user: AuthUser }>(`/api/auth/me/password`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  myOrders: (token?: string | null) => {
    void token;
    return request<{ items: PublicOrder[] }>(`/api/auth/orders`, { cache: "no-store" });
  },

  // === Admin ===
  listOrdersAdmin: (
    params: {
      from?: string;
      to?: string;
      status?: string;
      source?: string;
      /** Only orders containing this product. */
      productId?: string;
      /** Segment by whether the order's catalogue lines are on the shelf. */
      readyStock?: OrderStockFilter;
      /** "1" keeps only parcels the courier brought back, still unsettled. */
      courierProblem?: "1";
      sort?: OrderListSort;
      q?: string;
      page?: number;
      limit?: number;
    },
    token: string,
  ) =>
    request<{
      items: Order[];
      total: number;
      /** Orders per status under every filter except status, plus an "all" sum. */
      statusCounts: Record<string, number>;
      /** Brought-back parcels still unsettled, whatever the filters. */
      courierProblems?: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/api/orders${qs(params)}`, { token }),
  getOrderAdmin: (id: string, token: string) =>
    request<{ order: Order }>(`/api/orders/${id}`, { token }),
  updateOrder: (id: string, body: Partial<Order>, token: string) =>
    request<{ order: Order }>(`/api/orders/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  /**
   * Full order edit (customer, line items, money). Recomputes totals and
   * adjusts product stock server-side. Rejects orders already sent to the
   * courier or in a terminal status.
   */
  editOrder: (id: string, body: OrderEditPayload, token: string) =>
    request<{ order: Order }>(`/api/orders/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
      token,
    }),
  sendOrderToSteadfast: (orderId: string, token: string) =>
    request<{ item: unknown; order: Order }>(
      `/api/admin/steadfast/orders/${orderId}/create`,
      // Outlasts the server's own wait for Steadfast, so a slow answer is not
      // reported as a failure while the parcel is being created.
      { method: "POST", token, timeoutMs: 60_000 },
    ),
  getCustomerCheck: (orderId: string, token: string) =>
    request<CustomerCheck>(`/api/admin/steadfast/orders/${orderId}/customer-check`, { token }),
  /** Looks the phone number up at Steadfast and saves the result on the order. */
  checkCustomer: (orderId: string, token: string) =>
    request<CustomerCheck>(`/api/admin/steadfast/orders/${orderId}/customer-check`, {
      method: "POST",
      token,
      timeoutMs: 30_000,
    }),
  requestParcelReturn: (orderId: string, reason: string, token: string) =>
    request<{ order: Order }>(`/api/admin/steadfast/orders/${orderId}/return`, {
      method: "POST",
      body: JSON.stringify({ reason }),
      token,
      timeoutMs: 30_000,
    }),
  refreshParcelReturn: (orderId: string, token: string) =>
    request<{ order: Order }>(`/api/admin/steadfast/orders/${orderId}/return/refresh`, {
      method: "POST",
      token,
      timeoutMs: 30_000,
    }),
  listPayouts: (page: number, token: string) =>
    request<{ items: CourierPayout[]; hasMore: boolean }>(
      `/api/admin/steadfast/payouts?page=${page}`,
      { token, timeoutMs: 30_000 },
    ),
  listUnpaidParcels: (token: string) =>
    request<UnpaidParcels>(`/api/admin/steadfast/payouts/unpaid`, { token }),
  /** Matches a few unchecked payouts; call again while any remain. */
  checkNewPayouts: (token: string) =>
    request<{ checked: number; remaining: number }>(`/api/admin/steadfast/payouts/check-new`, {
      method: "POST",
      token,
      timeoutMs: 5 * 60_000,
    }),
  checkPayout: (id: string, status: string | undefined, token: string) =>
    request<{ parcels: CourierPayoutParcel[]; problems: number }>(
      `/api/admin/steadfast/payouts/${encodeURIComponent(id)}/check`,
      { method: "POST", body: JSON.stringify({ status }), token, timeoutMs: 30_000 },
    ),
  getMarketing: () => request<MarketingSettings>(`/api/admin/marketing`),
  /** `token` left out keeps the saved one, null takes it away. */
  saveMarketingPixels: (
    platform: "facebook" | "tiktok",
    body: { isOn: boolean; pixels: Array<{ pixelId: string; token?: string | null }> },
  ) =>
    request<MarketingSettings>(`/api/admin/marketing/${platform}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  saveMarketingGoogle: (body: MarketingSettings["google"]) =>
    request<MarketingSettings>(`/api/admin/marketing/google`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  testMarketingPixel: (platform: "facebook" | "tiktok", pixelId: string, testCode: string) =>
    request<{ ok: boolean; message?: string }>(`/api/admin/marketing/${platform}/test`, {
      method: "POST",
      body: JSON.stringify({ pixelId, testCode }),
    }),
  getConnector: () => request<ConnectorOverview>(`/api/admin/connector`),
  disconnectClaude: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/connector/connections/${id}`, { method: "DELETE" }),
  getConnectRequest: (request_: string) =>
    request<{ clientName: string; sendsTo: string; thisComputer: boolean }>(
      `/api/admin/connector/requests/${encodeURIComponent(request_)}`,
    ),
  answerConnectRequest: (request_: string, access: "full" | "view" | null) =>
    request<{ redirectTo: string }>(
      `/api/admin/connector/requests/${encodeURIComponent(request_)}/${access ? "allow" : "deny"}`,
      { method: "POST", body: JSON.stringify(access ? { access } : {}) },
    ),
  getSteadfastWebhook: (token: string) =>
    request<{ token: string; lastMessageAt: string | null }>(`/api/admin/steadfast/webhook`, {
      token,
    }),
  /**
   * Sync one order's courier status and persist it. The returned `order` is the
   * saved document — callers should replace their copy with it rather than
   * patching local state, otherwise the status reverts on the next reload.
   */
  syncCourierStatus: (orderId: string, token: string) =>
    request<SteadfastStatusResponse>(`/api/admin/steadfast/orders/${orderId}/sync`, {
      method: "POST",
      token,
    }),
  /** Sync many orders in one request. Runs sequentially server-side. */
  bulkSyncCourierStatus: (orderIds: string[], token: string) =>
    request<SteadfastBulkSyncResponse>(`/api/admin/steadfast/orders/bulk-sync`, {
      method: "POST",
      body: JSON.stringify({ orderIds }),
      token,
      // One Steadfast round-trip per order, so a full page can outlast the
      // 12s default by a wide margin.
      timeoutMs: 5 * 60_000,
    }),
  getSteadfastBalance: (token: string) =>
    request<{ item: unknown }>(`/api/admin/steadfast/balance`, {
      token,
      cache: "no-store",
    }),
  bulkSendOrdersToSteadfast: async (orderIds: string[], token: string) => {
    const results = await Promise.allSettled(
      orderIds.map((id) => api.sendOrderToSteadfast(id, token)),
    );
    return {
      successful: results.filter((r) => r.status === "fulfilled").length,
      failed: results.filter((r) => r.status === "rejected").length,
      skipped: 0,
      results,
    };
  },

  stats: (params: { from?: string; to?: string }, token: string) =>
    request<{
      totalOrders: number;
      revenue: number;
      pendingOrders: number;
      deliveredOrders: number;
      productsSold: number;
      lowStockCount: number;
      newCustomers: number;
      grossRevenue: number;
      discounts: number;
      grossCost: number;
      grossProfit: number;
      damagedQuantity: number;
      damagedCost: number;
      damagedEntries: number;
      statusBreakdown: Record<string, number>;
      revenueByDay: Array<{ _id: string; total: number; orders: number }>;
    }>(`/api/admin/stats${qs(params)}`, { token }),
  topProducts: (params: { from?: string; to?: string }, token: string) =>
    request<{ items: Array<{ _id: string; qty: number; revenue: number }> }>(
      `/api/admin/top-products${qs(params)}`,
      { token },
    ),
  deliveredProducts: (params: { from?: string; to?: string }, token: string) =>
    request<{
      items: Array<{
        _id: string;
        title: string;
        qty: number;
        revenue: number;
        orders: number;
      }>;
    }>(`/api/admin/delivered-products${qs(params)}`, { token }),
  /** The shop's accounts between two days, YYYY-MM-DD, both included. */
  getAccounts: (params: { from: string; to: string }) =>
    request<Accounts>(`/api/admin/accounting${qs(params)}`),
  getMoneyNow: () => request<MoneyNow>(`/api/admin/accounting/money`),
  saveMoneyCount: (body: { accounts: MoneyRow[]; owed: MoneyRow[] }) =>
    request<MoneyNow>(`/api/admin/accounting/money`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  addExpense: (body: ExpenseInput & { everyMonth: boolean }) =>
    request<{ item: Expense }>(`/api/admin/accounting/expenses`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  saveExpense: (id: string, body: ExpenseInput) =>
    request<{ item: Expense }>(`/api/admin/accounting/expenses/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteExpense: (id: string) =>
    request<{ item: Expense }>(`/api/admin/accounting/expenses/${id}`, { method: "DELETE" }),
  saveMonthlyExpense: (id: string, amount: number) =>
    request<{ item: MonthlyExpense }>(`/api/admin/accounting/monthly/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ amount }),
    }),
  deleteMonthlyExpense: (id: string) =>
    request<{ item: MonthlyExpense }>(`/api/admin/accounting/monthly/${id}`, { method: "DELETE" }),
  /** An old total for a whole year: put it in the list, or leave it out. */
  settleOldExpense: (id: string, add: boolean) =>
    request<{ settled: boolean }>(`/api/admin/accounting/undecided/${id}`, {
      method: "POST",
      body: JSON.stringify({ add }),
    }),
  recentOrders: (token: string) =>
    request<{ items: Order[] }>(`/api/admin/recent-orders`, { token }),
  notifications: (token: string) =>
    request<{ items: NotificationItem[] }>(`/api/admin/notifications`, { token }),
  listProductsAdmin: (params: { page?: number; limit?: number }, token: string) =>
    request<{
      items: Product[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      hasMore: boolean;
    }>(`/api/products/admin/all${qs(params)}`, { token, cache: "no-store" }),
  getProductAdmin: (id: string, token: string) =>
    request<{ item: Product }>(`/api/products/admin/item/${id}`, {
      token,
      cache: "no-store",
    }),
  // Inventory
  /** Every product with its stock, sales and what still has to be sent. */
  stockBoard: (token: string) =>
    request<StockBoard>(`/api/admin/stock`, { token, cache: "no-store" }),
  adjustStock: (body: StockUnitRef & ({ change: number } | { to: number }), token: string) =>
    request<{ item: StockProduct }>(`/api/admin/stock/adjust`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  stockArrived: (
    body: {
      lines: Array<StockUnitRef & { quantity: number; buyingPrice?: number }>;
      note?: string;
    },
    token: string,
  ) =>
    request<{ units: number }>(`/api/admin/stock/arrived`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  stockCounted: (lines: Array<StockUnitRef & { counted: number }>, token: string) =>
    request<{ counted: number; changed: number }>(`/api/admin/stock/count`, {
      method: "POST",
      body: JSON.stringify({ lines }),
      token,
    }),
  stockHistory: (params: { product?: string; page: number }, token: string) =>
    request<{ items: StockMove[]; hasMore: boolean }>(`/api/admin/stock/history${qs(params)}`, {
      token,
      cache: "no-store",
    }),
  markDamaged: (
    id: string,
    body: { quantity: number; reason?: string; selected?: Record<string, string> },
    token: string,
  ) =>
    request<{
      item: Product;
      damaged: {
        _id: string;
        title: string;
        quantity: number;
        unitCost: number;
        totalCost: number;
        reason: string;
        createdAt: string;
      };
    }>(`/api/admin/products/${id}/damage`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  listDamaged: (params: { from?: string; to?: string; limit?: number }, token: string) =>
    request<{
      items: Array<{
        _id: string;
        productId?: string;
        title: string;
        quantity: number;
        unitCost: number;
        totalCost: number;
        reason: string;
        createdAt: string;
      }>;
      quantity: number;
      cost: number;
      entries: number;
    }>(`/api/admin/damaged${qs(params)}`, { token }),
  updateProduct: (
    id: string,
    body: Partial<Product> & {
      /** The stock the form was opened with, so orders since then are kept. */
      stockSeen?: { stock: number; options: Record<string, number> };
    },
    token: string,
  ) =>
    request<{ item: Product }>(`/api/products/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  createProduct: (body: Partial<Product>, token: string) =>
    request<{ item: Product }>(`/api/products`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  deleteProduct: (id: string, token: string) =>
    request<void>(`/api/products/${id}`, { method: "DELETE", token }),

  // Categories
  listCategoriesAdmin: (token: string) =>
    request<{ items: CategoryItem[] }>(`/api/categories/admin/all`, {
      token,
      cache: "no-store",
    }),
  createCategory: (body: Partial<CategoryItem>, token: string) =>
    request<{ item: CategoryItem }>(`/api/categories`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  updateCategory: (id: string, body: Partial<CategoryItem>, token: string) =>
    request<{ item: CategoryItem }>(`/api/categories/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteCategory: (id: string, token: string) =>
    request<void>(`/api/categories/${id}`, { method: "DELETE", token }),

  // Customers
  customers: (params: { q?: string; page?: number; limit?: number }, token: string) =>
    request<{ items: AdminCustomer[]; total: number }>(`/api/admin/customers${qs(params)}`, {
      token,
    }),

  // Staff & users
  users: (params: { role?: UserRole | "all"; q?: string }, token: string) =>
    request<{ items: AdminUserSummary[] }>(`/api/admin/users${qs(params)}`, { token }),
  createUser: (
    body: {
      email: string;
      password: string;
      name?: string;
      phone?: string;
      role: "staff" | "admin";
    },
    token: string,
  ) =>
    request<{ item: AdminUserSummary }>(`/api/admin/users`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  updateUser: (
    id: string,
    body: Partial<AdminUserSummary> & { password?: string },
    token: string,
  ) =>
    request<{ item: AdminUserSummary }>(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteUser: (id: string, token: string) =>
    request<void>(`/api/admin/users/${id}`, { method: "DELETE", token }),

  // Coupons
  listCoupons: (token: string) => request<{ items: Coupon[] }>(`/api/admin/coupons`, { token }),
  createCoupon: (body: Partial<Coupon>, token: string) =>
    request<{ item: Coupon }>(`/api/admin/coupons`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  updateCoupon: (id: string, body: Partial<Coupon>, token: string) =>
    request<{ item: Coupon }>(`/api/admin/coupons/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteCoupon: (id: string, token: string) =>
    request<void>(`/api/admin/coupons/${id}`, { method: "DELETE", token }),

  // Hero Images
  getHeroImages: () =>
    request<{ items: HeroImageItem[] }>(`/api/hero-images`, {
      cache: "no-store",
    }),
  getContactChannels: () =>
    request<{ items: ContactChannel[] }>(`/api/settings/contact-channels`, {
      cache: "no-store",
    }),
  listContactChannelsAdmin: (token: string) =>
    request<{ items: ContactChannelAdmin[] }>(`/api/settings/contact-channels/admin/all`, {
      token,
    }),
  createContactChannel: (body: ContactChannelInput, token: string) =>
    request<{ item: ContactChannelAdmin }>(`/api/settings/contact-channels`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  updateContactChannel: (id: string, body: Partial<ContactChannelInput>, token: string) =>
    request<{ item: ContactChannelAdmin }>(`/api/settings/contact-channels/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteContactChannel: (id: string, token: string) =>
    request<void>(`/api/settings/contact-channels/${id}`, {
      method: "DELETE",
      token,
    }),
  getHomeMedia: () => request<HomeMedia>(`/api/settings/home-media`, { cache: "no-store" }),
  getHomeMediaAdmin: (token: string) =>
    request<HomeMedia>(`/api/settings/home-media/admin`, { token }),
  saveOfferPosition: (offerPosition: OfferPosition, token: string) =>
    request<{ offerPosition: OfferPosition }>(`/api/settings/offer-position`, {
      method: "PUT",
      body: JSON.stringify({ offerPosition }),
      token,
    }),
  savePopup: (body: PopupBannerSettings, token: string) =>
    request<{ popup: PopupBannerSettings }>(`/api/settings/popup`, {
      method: "PUT",
      body: JSON.stringify(body),
      token,
    }),
  createOfferBanner: (body: OfferBannerInput, token: string) =>
    request<{ item: OfferBannerItem }>(`/api/settings/shop-banners`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  updateOfferBanner: (id: string, body: Partial<OfferBannerInput>, token: string) =>
    request<{ item: OfferBannerItem }>(`/api/settings/shop-banners/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteOfferBanner: (id: string, token: string) =>
    request<void>(`/api/settings/shop-banners/${id}`, {
      method: "DELETE",
      token,
    }),
  reorderOfferBanners: (order: Array<{ id: string; order: number }>, token: string) =>
    request<{ items: OfferBannerItem[] }>(`/api/settings/shop-banners/reorder`, {
      method: "POST",
      body: JSON.stringify({ order }),
      token,
    }),
  listHeroImagesAdmin: (token: string) =>
    request<{ items: HeroImageItem[] }>(`/api/hero-images/admin/all`, { token }),
  createHeroImage: (
    body: {
      imageUrl: string;
      mediaUrl?: string;
      mediaType?: "image" | "video";
      publicId: string;
      order?: number;
      isActive?: boolean;
      title?: string;
      subtitle?: string;
      link?: string;
    },
    token: string,
  ) =>
    request<{ item: HeroImageItem }>(`/api/hero-images`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
    }),
  updateHeroImage: (
    id: string,
    body: Partial<{
      imageUrl: string;
      mediaUrl: string;
      mediaType: "image" | "video";
      order: number;
      isActive: boolean;
      title: string;
      subtitle: string;
      link: string;
    }>,
    token: string,
  ) =>
    request<{ item: HeroImageItem }>(`/api/hero-images/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteHeroImage: (id: string, token: string) =>
    request<void>(`/api/hero-images/${id}`, { method: "DELETE", token }),
  reorderHeroImages: (order: Array<{ id: string; order: number }>, token: string) =>
    request<{ items: HeroImageItem[] }>(`/api/hero-images/reorder`, {
      method: "POST",
      body: JSON.stringify({ order }),
      token,
    }),

  // === Portfolio CMS (hidden) ===
  // Video uploads are large, so they opt out of the default 12s request timeout.
  getGoobliqueHero: () => request<GoobliqueHero>(`/api/v1/gooblique/hero`, { cache: "no-store" }),
  updateGoobliqueHero: (body: FormData, token: string) =>
    request<GoobliqueHero>(`/api/v1/gooblique/hero`, {
      method: "PUT",
      body,
      token,
      timeoutMs: UPLOAD_TIMEOUT_MS,
    }),
  listDemoVideos: () =>
    request<{ items: DemoVideoItem[] }>(`/api/v1/gooblique/demo-videos`, {
      cache: "no-store",
    }),
  createDemoVideo: (body: FormData, token: string) =>
    request<{ item: DemoVideoItem }>(`/api/v1/gooblique/demo-videos`, {
      method: "POST",
      body,
      token,
      timeoutMs: UPLOAD_TIMEOUT_MS,
    }),
  updateDemoVideo: (id: string, body: FormData, token: string) =>
    request<{ item: DemoVideoItem }>(`/api/v1/gooblique/demo-videos/${id}`, {
      method: "PUT",
      body,
      token,
      timeoutMs: UPLOAD_TIMEOUT_MS,
    }),
  deleteDemoVideo: (id: string, token: string) =>
    request<{ item: DemoVideoItem }>(`/api/v1/gooblique/demo-videos/${id}`, {
      method: "DELETE",
      token,
    }),
  reorderDemoVideos: (order: Array<{ id: string; order: number }>, token: string) =>
    request<{ items: DemoVideoItem[] }>(`/api/v1/gooblique/demo-videos/reorder`, {
      method: "POST",
      body: JSON.stringify({ order }),
      token,
    }),
};
