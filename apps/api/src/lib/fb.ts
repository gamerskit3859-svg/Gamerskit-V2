import { createHash, randomUUID } from "node:crypto";
import { env } from "../env.js";

export type FbServerEvent = {
  event_name: string;
  event_id?: string;
  event_time?: number;
  event_source_url?: string;
  action_source?: "website" | "system_generated" | "physical_store" | "other";
  user_data?: {
    em?: string[]; // already hashed or raw email (we hash if raw)
    ph?: string[];
    fn?: string[];
    ln?: string[];
    ct?: string[];
    country?: string[];
    external_id?: string[];
    client_ip_address?: string;
    client_user_agent?: string;
    fbp?: string;
    fbc?: string;
  };
  custom_data?: {
    currency?: string;
    value?: number;
    content_ids?: string[];
    content_type?: "product" | "product_group";
    content_name?: string;
    content_category?: string;
    contents?: Array<{ id: string; quantity: number; item_price?: number }>;
    num_items?: number;
    order_id?: string;
  };
};

const sha256 = (s: string) =>
  createHash("sha256").update(s.trim().toLowerCase()).digest("hex");

export function hashUserData(input: {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  city?: string;
  externalId?: string;
}) {
  const out: NonNullable<FbServerEvent["user_data"]> = {};
  if (input.email) out.em = [sha256(input.email)];
  if (input.phone) {
    const phone = normalizePhone(input.phone);
    if (phone) out.ph = [sha256(phone)];
  }
  if (input.firstName) out.fn = [sha256(input.firstName)];
  if (input.lastName) out.ln = [sha256(input.lastName)];
  if (input.city) {
    const city = input.city.toLowerCase().replace(/[^a-z]/g, "");
    if (city) out.ct = [sha256(city)];
  }
  if (input.externalId) out.external_id = [sha256(input.externalId)];
  // Every customer is in Bangladesh; country is a cheap match-quality boost.
  out.country = [sha256("bd")];
  return out;
}

/**
 * Meta wants phone numbers with the country code, digits only
 * (8801712345678). Customers type 01712345678 or +880 1712-345678.
 */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (/^01[3-9]\d{8}$/.test(d)) return `88${d}`;
  if (/^1[3-9]\d{8}$/.test(d)) return `880${d}`;
  return d;
}

/** x-forwarded-for can be "client, proxy1, proxy2"; Meta wants one IP. */
export function firstIp(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const ip = raw?.split(",")[0]?.trim().replace(/^::ffff:/, "");
  return ip || undefined;
}

export function capiConfigured(): boolean {
  return Boolean(env.FB_PIXEL_ID && env.FB_CAPI_TOKEN);
}

let warnedMissingToken = false;

export function newEventId(): string {
  return randomUUID();
}

/**
 * Send a server event to Meta's Conversions API.
 * The same event_id should be used by the browser Pixel firing so Meta dedupes.
 */
export async function sendCapiEvent(
  event: FbServerEvent,
): Promise<{ ok: boolean; status: number; body: unknown }> {
  if (!capiConfigured()) {
    if (env.NODE_ENV === "production") {
      // Log once so a missing token shows up in the container logs instead
      // of every Purchase silently never reaching Meta.
      if (!warnedMissingToken) {
        warnedMissingToken = true;
        console.warn(
          "[fb] Conversions API DISABLED: FB_CAPI_TOKEN is not set, server events are not sent to Meta.",
        );
      }
    } else {
      console.info(
        "[fb] CAPI skipped (missing FB_PIXEL_ID/FB_CAPI_TOKEN):",
        event.event_name,
        event.event_id,
      );
    }
    return { ok: false, status: 0, body: { skipped: true } };
  }
  const payload = {
    data: [
      {
        event_time: event.event_time ?? Math.floor(Date.now() / 1000),
        action_source: event.action_source ?? "website",
        ...event,
      },
    ],
    test_event_code: env.FB_TEST_EVENT_CODE || undefined,
  };
  const url = `https://graph.facebook.com/v21.0/${env.FB_PIXEL_ID}/events?access_token=${encodeURIComponent(env.FB_CAPI_TOKEN)}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error("[fb] CAPI error", res.status, body);
    } else if (env.NODE_ENV !== "production") {
      console.info("[fb] CAPI ok", event.event_name, event.event_id);
    }
    return { ok: res.ok, status: res.status, body };
  } catch (err) {
    console.error("[fb] CAPI fetch failed", err);
    return { ok: false, status: 0, body: { error: String(err) } };
  }
}
