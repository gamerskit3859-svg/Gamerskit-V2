import { Router } from "express";
import { z } from "zod";
import { firstIp } from "../lib/fb.js";
import { sendShopEvent } from "../lib/shop-events.js";

const router = Router();

const eventSchema = z.object({
  event_name: z.string().max(60),
  event_id: z.string().max(100),
  event_source_url: z.string().optional(),
  user_data: z
    .object({
      email: z.string().optional(),
      phone: z.string().optional(),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      city: z.string().optional(),
      externalId: z.string().optional(),
      fbp: z.string().optional(),
      fbc: z.string().optional(),
      ttp: z.string().optional(),
      ttclid: z.string().optional(),
    })
    .default({}),
  custom_data: z
    .object({
      currency: z.string().optional(),
      value: z.number().optional(),
      content_ids: z.array(z.string()).optional(),
      content_name: z.string().optional(),
      content_category: z.string().optional(),
      contents: z
        .array(
          z.object({
            id: z.string(),
            name: z.string().optional(),
            quantity: z.number(),
            item_price: z.number().optional(),
          }),
        )
        .optional(),
      order_id: z.string().optional(),
    })
    .optional(),
});

/**
 * What the shopper's browser saw, passed on to Facebook and TikTok with hashed
 * customer data, IP and user agent. The browser tags send the same event with
 * the SAME event_id, so each platform counts the pair once.
 */
router.post("/event", async (req, res) => {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const { event_name, event_id, event_source_url, user_data, custom_data } = parsed.data;
  await sendShopEvent({
    name: event_name,
    id: event_id,
    fromWebsite: true,
    url: event_source_url,
    user: {
      ...user_data,
      ip: firstIp(req.headers["x-forwarded-for"]) ?? firstIp(req.ip),
      userAgent: req.headers["user-agent"],
    },
    content: custom_data && {
      value: custom_data.value,
      currency: custom_data.currency,
      ids: custom_data.content_ids,
      name: custom_data.content_name,
      category: custom_data.content_category,
      items: custom_data.contents?.map(({ item_price, ...item }) => ({
        ...item,
        price: item_price,
      })),
      orderId: custom_data.order_id,
    },
  });
  res.json({ ok: true });
});

export default router;
