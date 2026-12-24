import { createHash } from "node:crypto";
import { normalizePhone } from "./fb.js";
import { post, type Sender } from "./ad-request.js";

const URL = "https://business-api.tiktok.com/open_api/v1.3/event/track/";

/** Ours to TikTok's. What is not here, TikTok has no use for (a login, a page view). */
const NAMES: Record<string, string> = {
  ViewContent: "ViewContent",
  AddToCart: "AddToCart",
  InitiateCheckout: "InitiateCheckout",
  AddPaymentInfo: "AddPaymentInfo",
  Purchase: "CompletePayment",
  Search: "Search",
  CompleteRegistration: "CompleteRegistration",
};

const sha256 = (s: string) => createHash("sha256").update(s.trim().toLowerCase()).digest("hex");

export const sendToTikTok: Sender = async ({ pixelId, token }, event, testCode) => {
  const name = NAMES[event.name];
  // Orders typed in by the admin did not happen on the website this pixel is for.
  if (!name || !event.fromWebsite) return null;
  const { user, content } = event;
  const phone = user.phone && normalizePhone(user.phone);
  return post(
    "tiktok",
    URL,
    token,
    {
      event_source: "web",
      event_source_id: pixelId,
      test_event_code: testCode,
      data: [
        {
          event: name,
          event_time: Math.floor(Date.now() / 1000),
          event_id: event.id,
          user: {
            email: user.email ? sha256(user.email) : undefined,
            phone: phone ? sha256(`+${phone}`) : undefined,
            external_id: user.externalId ? sha256(user.externalId) : undefined,
            ttp: user.ttp,
            ttclid: user.ttclid,
            ip: user.ip,
            user_agent: user.userAgent,
          },
          page: { url: event.url },
          properties: content && {
            value: content.value,
            currency: content.currency ?? "BDT",
            content_type: content.ids?.length ? "product" : undefined,
            contents: content.items?.map((item) => ({
              content_id: item.id,
              content_type: "product",
              content_name: item.name,
              quantity: item.quantity,
              price: item.price,
            })),
            order_id: content.orderId,
            query: name === "Search" ? content.name : undefined,
          },
        },
      ],
    },
    // TikTok answers 200 even when it refuses; the code says which.
    (answer, ok) => ({
      ok: ok && (answer.code ?? 0) === 0,
      message: typeof answer.message === "string" ? answer.message : undefined,
    }),
    { "Access-Token": token },
  );
};
