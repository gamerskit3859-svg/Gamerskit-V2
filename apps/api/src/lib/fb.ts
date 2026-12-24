import { createHash, randomUUID } from "node:crypto";
import { post, type Sender, type ShopEvent } from "./ad-request.js";

/** Meta drops a version about two years after the next one comes out. */
const GRAPH_VERSION = "v27.0";

const sha256 = (s: string) => createHash("sha256").update(s.trim().toLowerCase()).digest("hex");

function hashUserData(input: ShopEvent["user"]) {
  const phone = input.phone && normalizePhone(input.phone);
  const city = input.city?.toLowerCase().replace(/[^a-z]/g, "");
  return {
    em: input.email ? [sha256(input.email)] : undefined,
    ph: phone ? [sha256(phone)] : undefined,
    fn: input.firstName ? [sha256(input.firstName)] : undefined,
    ln: input.lastName ? [sha256(input.lastName)] : undefined,
    ct: city ? [sha256(city)] : undefined,
    external_id: input.externalId ? [sha256(input.externalId)] : undefined,
    // Every customer is in Bangladesh; country is a cheap match-quality boost.
    country: [sha256("bd")],
  };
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
  const ip = raw
    ?.split(",")[0]
    ?.trim()
    .replace(/^::ffff:/, "");
  return ip || undefined;
}

export function newEventId(): string {
  return randomUUID();
}

/** Meta's Conversions API. */
export const sendToFacebook: Sender = async ({ pixelId, token }, event, testCode) => {
  const { user, content } = event;
  return post(
    "fb",
    `https://graph.facebook.com/${GRAPH_VERSION}/${pixelId}/events`,
    token,
    {
      access_token: token,
      test_event_code: testCode,
      data: [
        {
          event_name: event.name,
          event_id: event.id,
          event_time: Math.floor(Date.now() / 1000),
          action_source: event.fromWebsite ? "website" : "system_generated",
          // Meta rejects "website" events without it.
          event_source_url: event.url,
          user_data: {
            ...hashUserData(user),
            fbp: user.fbp,
            fbc: user.fbc,
            client_ip_address: user.ip,
            client_user_agent: user.userAgent,
          },
          custom_data: content && {
            currency: content.currency ?? "BDT",
            value: content.value,
            // Not for searches and logins, which carry no product ids.
            content_type: content.ids?.length ? "product" : undefined,
            content_ids: content.ids,
            content_name: content.name,
            content_category: content.category,
            contents: content.items?.map(({ id, quantity, price }) => ({
              id,
              quantity,
              item_price: price,
            })),
            num_items: content.items?.reduce((sum, item) => sum + item.quantity, 0),
            order_id: content.orderId,
          },
        },
      ],
    },
    (answer, ok) => ({
      ok,
      message: (answer.error as { message?: string } | undefined)?.message,
    }),
  );
};
