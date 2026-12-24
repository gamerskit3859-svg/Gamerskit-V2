"use client";
/**
 * What shoppers do, told to the ad accounts set up in Admin → Marketing.
 *
 * Every event goes out twice with one event id: from the browser
 * (lib/ad-tags.ts) and from our server (/api/fb/event), which still gets
 * through when the browser one is blocked. Each company counts the pair once.
 */
import type { FbDataLayerItem, FbEventName } from "@/types/shared";
import { sendAdEvent, sendPageView } from "@/lib/ad-tags";
import { useAuth } from "@/lib/auth";

function rid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `evt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function readCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(new RegExp(`(^| )${name}=([^;]+)`));
  return match?.[2];
}

function getTrackedUser(): TrackPayload["user"] | undefined {
  const user = useAuth.getState().user;
  if (!user) return undefined;
  return {
    email: user.email,
    phone: user.phone,
    firstName: user.name?.split(" ")[0],
    lastName: user.name?.split(" ").slice(1).join(" "),
  };
}

export type TrackPayload = {
  event: FbEventName;
  eventId?: string;
  sendCapi?: boolean;
  value?: number;
  currency?: string;
  contentIds?: string[];
  contentName?: string;
  contentCategory?: string;
  items?: FbDataLayerItem[];
  orderId?: string;
  user?: {
    email?: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
    city?: string;
  };
};

type CartLikeLine = {
  productId: string;
  variantSku?: string;
  title: string;
  category?: string;
  unitPrice: number;
  quantity: number;
};

export function track(p: TrackPayload): string {
  const eventId = p.eventId ?? rid();
  if (typeof window === "undefined") return eventId;
  const currency = p.currency ?? "BDT";

  void sendAdEvent({
    name: p.event,
    id: eventId,
    value: p.value,
    currency,
    contentIds: p.contentIds,
    contentName: p.contentName,
    contentCategory: p.contentCategory,
    items: p.items,
    orderId: p.orderId,
  });

  // Fire and forget: ad blockers often stop this one, which is fine.
  if (p.sendCapi !== false) {
    void fetch("/api/fb/event", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        event_name: p.event,
        event_id: eventId,
        event_source_url: window.location.href,
        user_data: { ...(p.user ?? getTrackedUser()), ...clickIds() },
        custom_data: {
          currency,
          value: p.value,
          content_ids: p.contentIds,
          content_name: p.contentName,
          content_category: p.contentCategory,
          contents: p.items?.map((i) => ({
            id: i.id,
            name: i.name,
            quantity: i.quantity,
            item_price: i.price,
          })),
          order_id: p.orderId,
        },
      }),
    }).catch(() => null);
  }
  return eventId;
}

export function createEventId(): string {
  return rid();
}

export function getBrowserMeta() {
  if (typeof window === "undefined") {
    return {};
  }

  return {
    ...clickIds(),
    clientUserAgent: window.navigator.userAgent,
  };
}

/** One page of the shop. The admin's own pages are nobody's visit. */
export function trackPageView(path: string) {
  if (/^\/(admin|connect)(\/|$)/.test(path)) return;
  rememberTikTokClick();
  void sendPageView();
}

/** A name people can read in the reports; `category` alone is a database id. */
const categoryOf = (product: { category?: string; categorySlug?: string }) =>
  product.categorySlug || product.category;

export function trackViewContent(product: {
  _id: string;
  sku?: string;
  title: string;
  category?: string;
  categorySlug?: string;
  price: number;
}) {
  const itemId = product._id; // must match the catalog feed id (routes/feed.ts)
  return track({
    event: "ViewContent",
    contentIds: [itemId],
    contentName: product.title,
    contentCategory: categoryOf(product),
    value: product.price,
    currency: "BDT",
    items: [
      {
        id: itemId,
        name: product.title,
        category: categoryOf(product),
        price: product.price,
        quantity: 1,
      },
    ],
  });
}

export function trackAddToCart(
  product: {
    _id: string;
    sku?: string;
    title: string;
    category?: string;
    categorySlug?: string;
    price: number;
  },
  quantity = 1,
) {
  const itemId = product._id; // must match the catalog feed id (routes/feed.ts)
  return track({
    event: "AddToCart",
    contentIds: [itemId],
    contentName: product.title,
    contentCategory: categoryOf(product),
    value: product.price * quantity,
    currency: "BDT",
    items: [
      {
        id: itemId,
        name: product.title,
        category: categoryOf(product),
        price: product.price,
        quantity,
      },
    ],
  });
}

export function trackInitiateCheckout(
  lines: CartLikeLine[],
  user?: TrackPayload["user"],
) {
  return track({
    event: "InitiateCheckout",
    currency: "BDT",
    value: lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0),
    contentIds: lines.map((line) => line.productId),
    items: lines.map((line) => ({
      id: line.productId,
      name: line.title,
      category: line.category,
      price: line.unitPrice,
      quantity: line.quantity,
    })),
    user,
  });
}

export function trackPurchase(args: {
  eventId: string;
  orderId: string;
  value: number;
  items: Array<{
    id: string;
    name: string;
    category?: string;
    price: number;
    quantity: number;
  }>;
  user?: TrackPayload["user"];
}) {
  return track({
    event: "Purchase",
    eventId: args.eventId,
    sendCapi: false,
    currency: "BDT",
    value: args.value,
    orderId: args.orderId,
    contentIds: args.items.map((item) => item.id),
    items: args.items,
    user: args.user,
  });
}

/** The ad companies' own ids for this visitor, which tie a sale to the ad. */
function clickIds() {
  return {
    fbp: readCookie("_fbp"),
    fbc: readCookie("_fbc") ?? fbcFromUrl(),
    ttp: readCookie("_ttp"),
    ttclid: readCookie("ttclid") ?? savedTikTokClick(),
  };
}

const TIKTOK_CLICK = "gk:ttclid";

/** The id is only in the address of the page the ad opened, not at checkout. */
function rememberTikTokClick() {
  const click = new URLSearchParams(window.location.search).get("ttclid");
  try {
    if (click) sessionStorage.setItem(TIKTOK_CLICK, click);
  } catch {
    // Storage is off: the sale still counts, only less surely for the ad.
  }
}

function savedTikTokClick(): string | undefined {
  try {
    return sessionStorage.getItem(TIKTOK_CLICK) ?? undefined;
  } catch {
    return undefined;
  }
}

function fbcFromUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const params = new URLSearchParams(window.location.search);
  const fbclid = params.get("fbclid");
  if (!fbclid) return undefined;
  return `fb.1.${Date.now()}.${fbclid}`;
}
