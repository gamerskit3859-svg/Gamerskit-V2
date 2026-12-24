/**
 * The ad companies' own scripts: Facebook (Meta), Google and TikTok. Which ones
 * run, and for which account, is set in Admin → Marketing.
 */
import type { FbDataLayerItem, FbEventName } from "@/types/shared";
import { TAGS_URL } from "@/lib/ad-tags-script";

export type AdTags = {
  facebook: { pixelIds: string[] } | null;
  google: { adsId: string; purchaseLabel: string; analyticsId: string } | null;
  tiktok: { pixelIds: string[] } | null;
};

/** Something a shopper did, ready to send. */
export type AdEvent = {
  name: FbEventName;
  /** The server sends the same id, so each company counts the pair once. */
  id: string;
  value?: number;
  currency: string;
  contentIds?: string[];
  contentName?: string;
  contentCategory?: string;
  items?: FbDataLayerItem[];
  orderId?: string;
};

type Call = (...args: unknown[]) => void;
type Fbq = Call & {
  callMethod?: Call;
  queue: unknown[][];
  push: Call;
  loaded: boolean;
  version: string;
  disablePushState: boolean;
};
type Ttq = unknown[][] & {
  methods: string[];
  _i: Record<string, unknown[] & { _u?: string }>;
  _t: Record<string, number>;
  _o: Record<string, object>;
  page?: Call;
  track?: Call;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
    dataLayer?: unknown[];
    gtag?: Call;
    ttq?: Ttq;
    TiktokAnalyticsObject?: string;
    __gkTags?: Promise<AdTags | null>;
  }
}

/** Used when our server does not answer, so a hiccup never loses the visit. */
const FALLBACK: AdTags = {
  facebook: { pixelIds: [process.env.NEXT_PUBLIC_FB_PIXEL_ID || "649455848240895"] },
  google: null,
  tiktok: null,
};

function addScript(src: string) {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

/** Once started, "track" goes to every pixel. */
function startFacebook(pixelIds: string[]) {
  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  }) as Fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";
  fbq.queue = [];
  // We report every page ourselves; on its own Facebook would count it again.
  fbq.disablePushState = true;
  window.fbq = window._fbq = fbq;
  for (const pixelId of pixelIds) fbq("init", pixelId);
  addScript("https://connect.facebook.net/en_US/fbevents.js");
}

function startGoogle({ adsId, analyticsId }: NonNullable<AdTags["google"]>) {
  const ids = [adsId, analyticsId].filter(Boolean);
  if (ids.length === 0) return;
  window.dataLayer = window.dataLayer ?? [];
  // Google reads the `arguments` object itself; a plain array is ignored.
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("js", new Date());
  for (const id of ids) window.gtag("config", id);
  addScript(`https://www.googletagmanager.com/gtag/js?id=${ids[0]}`);
}

const TIKTOK_METHODS = [
  "page",
  "track",
  "identify",
  "instances",
  "debug",
  "on",
  "off",
  "once",
  "ready",
  "alias",
  "group",
  "enableCookie",
  "disableCookie",
  "holdConsent",
  "revokeConsent",
  "grantConsent",
];

/**
 * TikTok's base code: a queue its script empties once it has loaded. What is in
 * it goes to every pixel.
 */
function startTikTok(pixelIds: string[]) {
  const src = "https://analytics.tiktok.com/i18n/pixel/events.js";
  const ttq = [] as unknown as Ttq;
  ttq.methods = TIKTOK_METHODS;
  for (const method of TIKTOK_METHODS) {
    Object.assign(ttq, { [method]: (...args: unknown[]) => void ttq.push([method, ...args]) });
  }
  ttq._i = {};
  ttq._t = {};
  ttq._o = {};
  for (const pixelId of pixelIds) {
    ttq._i[pixelId] = Object.assign([], { _u: src });
    ttq._t[pixelId] = Date.now();
    ttq._o[pixelId] = {};
  }
  window.TiktokAnalyticsObject = "ttq";
  window.ttq = ttq;
  // Only the first page: later ones it notices by itself.
  ttq.page?.();
  for (const pixelId of pixelIds) addScript(`${src}?sdkid=${pixelId}&lib=ttq`);
}

let started: Promise<AdTags> | null = null;

/** The accounts that are on, with their scripts started. The first call starts them. */
function tags(): Promise<AdTags> {
  started ??= (async () => {
    // Asked for in the page's head, so it is usually here already.
    const asked =
      window.__gkTags ??
      fetch(TAGS_URL).then((res) => (res.ok ? (res.json() as Promise<AdTags>) : null));
    const on = (await asked.catch(() => null)) ?? FALLBACK;
    if (on.facebook) startFacebook(on.facebook.pixelIds);
    if (on.google) startGoogle(on.google);
    if (on.tiktok) startTikTok(on.tiktok.pixelIds);
    return on;
  })();
  return started;
}

/** Blockers sometimes swap a tag for one that throws. That must not reach the page. */
function safely(send: () => void) {
  try {
    send();
  } catch {
    // Blocked: nothing to do about it.
  }
}

/** Only Facebook is told: Google and TikTok notice a new page by themselves. */
export async function sendPageView() {
  const on = await tags();
  if (on.facebook) safely(() => window.fbq?.("track", "PageView"));
}

export async function sendAdEvent(event: AdEvent) {
  const on = await tags();
  if (on.facebook) safely(() => window.fbq?.("track", event.name, facebookParams(event), { eventID: event.id }));
  if (on.google) safely(() => sendToGoogle(on.google!, event));
  if (on.tiktok) safely(() => sendToTikTok(event));
}

function facebookParams(event: AdEvent) {
  return {
    value: event.value,
    currency: event.currency,
    content_ids: event.contentIds,
    content_name: event.contentName,
    content_category: event.contentCategory,
    contents: event.items?.map(({ id, quantity, price }) => ({ id, quantity, item_price: price })),
    num_items: event.items?.reduce((sum, item) => sum + item.quantity, 0),
    order_id: event.orderId,
    // Only with product ids: a search or a login is not a product event, and
    // Meta counts one labelled as such as "missing content IDs".
    content_type: event.contentIds?.length ? "product" : undefined,
  };
}

const GOOGLE_NAMES: Partial<Record<FbEventName, string>> = {
  ViewContent: "view_item",
  AddToCart: "add_to_cart",
  RemoveFromCart: "remove_from_cart",
  InitiateCheckout: "begin_checkout",
  AddPaymentInfo: "add_payment_info",
  Purchase: "purchase",
  Search: "search",
  Lead: "login",
  CompleteRegistration: "sign_up",
};

function sendToGoogle(
  { adsId, purchaseLabel }: NonNullable<AdTags["google"]>,
  event: AdEvent,
) {
  const name = GOOGLE_NAMES[event.name];
  if (!name || !window.gtag) return;
  const sale = { value: event.value, currency: event.currency, transaction_id: event.orderId };
  window.gtag(
    "event",
    name,
    event.name === "Search"
      ? { search_term: event.contentName }
      : event.items
        ? {
            ...sale,
            items: event.items.map((item) => ({
              // Analytics reads item_*, Google Ads reads id with the vertical.
              item_id: item.id,
              item_name: item.name,
              item_category: item.category,
              id: item.id,
              google_business_vertical: "retail",
              price: item.price,
              quantity: item.quantity,
            })),
          }
        : event.value === undefined
          ? {}
          : sale,
  );
  // What Google Ads counts as a sale.
  if (event.name === "Purchase" && adsId && purchaseLabel) {
    window.gtag("event", "conversion", { ...sale, send_to: `${adsId}/${purchaseLabel}` });
  }
}

// Must match the names lib/tiktok.ts sends from the server.
const TIKTOK_NAMES: Partial<Record<FbEventName, string>> = {
  ViewContent: "ViewContent",
  AddToCart: "AddToCart",
  InitiateCheckout: "InitiateCheckout",
  AddPaymentInfo: "AddPaymentInfo",
  Purchase: "CompletePayment",
  Search: "Search",
  CompleteRegistration: "CompleteRegistration",
};

function sendToTikTok(event: AdEvent) {
  const name = TIKTOK_NAMES[event.name];
  if (!name) return;
  window.ttq?.track?.(
    name,
    {
      value: event.value,
      currency: event.currency,
      query: event.name === "Search" ? event.contentName : undefined,
      content_type: event.contentIds?.length ? "product" : undefined,
      contents: event.items?.map((item) => ({
        content_id: item.id,
        content_type: "product",
        content_name: item.name,
        quantity: item.quantity,
        price: item.price,
      })),
    },
    { event_id: event.id },
  );
}
