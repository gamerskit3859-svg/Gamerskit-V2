import { Router } from "express";
import type { Response } from "express";
import { z } from "zod";
import { adminOnlyRequired, adminRequired } from "../lib/auth.js";
import { setPrivateNoStore } from "../lib/http.js";
import { OrderModel } from "../models/Order.js";
import { SiteSettingsModel } from "../models/SiteSettings.js";
import {
  checkNewPayouts,
  checkPayout,
  listPayouts,
  unpaidParcels,
} from "../lib/courier-payouts.js";
import { sendOrderToCourier } from "../lib/courier-send.js";
import {
  fetchCourierStatus,
  getRecord,
  nestedRecord,
  normalizeCourierStatus,
  persistCourierStatus,
  pickString,
} from "../lib/courier-sync.js";
import { fetchCourierScore, shopHistory } from "../lib/customer-check.js";
import { steadfastWebhookToken } from "../lib/steadfast-token.js";
import {
  steadfastService,
  SteadfastApiError,
  type SteadfastCreateOrderPayload,
  type SteadfastJson,
} from "../services/steadfast.service.js";

const router = Router();

router.use(adminRequired);
router.use((_req, res, next) => {
  setPrivateNoStore(res);
  next();
});

const createOrderSchema = z.object({
  invoice: z.string().min(1),
  recipient_name: z.string().min(1),
  recipient_phone: z.string().min(5),
  alternative_phone: z.string().optional(),
  recipient_email: z.string().email().optional().or(z.literal("")),
  recipient_address: z.string().min(2),
  cod_amount: z.number().min(0),
  note: z.string().optional(),
  item_description: z.string().optional(),
  total_lot: z.number().int().min(1).optional(),
  delivery_type: z.union([z.literal(0), z.literal(1)]).optional(),
});

const bulkOrderSchema = z.object({
  data: z.array(createOrderSchema).min(1).optional(),
  orders: z.array(createOrderSchema).min(1).optional(),
});

const bulkGamersKitOrderSchema = z.object({
  orderIds: z.array(z.string().min(1)).min(1).max(500),
});

function sendSteadfastError(res: Response, err: unknown) {
  if (err instanceof SteadfastApiError) {
    res.status(err.status).json({ error: err.message, details: err.details });
    return;
  }
  res.status(500).json({ error: (err as Error).message || "Steadfast request failed" });
}

router.post("/orders/:id/create", async (req, res) => {
  try {
    res.status(201).json(await sendOrderToCourier(req.params.id));
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

// Sync one order's courier status and SAVE it. The read-only /status/* routes
// below just proxy Steadfast, which is why a synced status used to disappear on
// reload — this is the route the admin UI calls.
router.post("/orders/:id/sync", async (req, res) => {
  try {
    const order = await OrderModel.findById(req.params.id).lean();
    if (!order) {
      res.status(404).json({ error: "order not found" });
      return;
    }
    if (!order.courier) {
      res.status(400).json({ error: "This order has not been sent to the courier yet." });
      return;
    }

    const result = await fetchCourierStatus(order);
    const { order: updated, deliveryStatus } = await persistCourierStatus(order, result);
    res.json({ item: result, order: updated, deliveryStatus });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

// Bulk sync for the "Sync all" button. Runs sequentially rather than in
// parallel to stay within Steadfast's rate limit, and reports per-order
// failures instead of aborting the whole batch on the first error.
router.post("/orders/bulk-sync", async (req, res) => {
  const parsed = bulkGamersKitOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const orders = await OrderModel.find({
    _id: { $in: parsed.data.orderIds },
  }).lean();

  const updatedOrders: unknown[] = [];
  const failures: Array<{ orderId: string; orderNumber?: string; error: string }> = [];
  let skipped = 0;

  for (const order of orders) {
    if (!order.courier) {
      skipped += 1;
      continue;
    }
    try {
      const result = await fetchCourierStatus(order);
      const { order: updated } = await persistCourierStatus(order, result);
      if (updated) updatedOrders.push(updated);
    } catch (err) {
      failures.push({
        orderId: String(order._id),
        orderNumber: order.orderNumber,
        error:
          err instanceof SteadfastApiError
            ? err.message
            : (err as Error).message || "Steadfast request failed",
      });
    }
  }

  res.json({
    orders: updatedOrders,
    successful: updatedOrders.length,
    failed: failures.length,
    skipped: skipped + (parsed.data.orderIds.length - orders.length),
    failures,
  });
});

// One parcel at a time through the same guarded path as a single send, so every
// parcel is recorded on its order and none can be created twice.
router.post("/orders/bulk-create", async (req, res) => {
  const parsed = bulkGamersKitOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const orders: unknown[] = [];
  const failures: Array<{ orderId: string; error: string }> = [];
  for (const orderId of parsed.data.orderIds) {
    try {
      orders.push((await sendOrderToCourier(orderId)).order);
    } catch (err) {
      failures.push({ orderId, error: (err as Error).message });
    }
  }
  res.status(201).json({ orders, count: orders.length, failures });
});

// How the customer's earlier parcels ended: with this shop, and, once looked
// up, with every Steadfast seller. Looking up is a separate step because it is
// a call to Steadfast.
router.get("/orders/:id/customer-check", async (req, res) => {
  const order = await OrderModel.findById(req.params.id)
    .select("customer.phone courierScore")
    .lean();
  if (!order) {
    res.status(404).json({ error: "order not found" });
    return;
  }
  res.json({ history: await shopHistory(order), score: order.courierScore ?? null });
});

router.post("/orders/:id/customer-check", async (req, res) => {
  try {
    const order = await OrderModel.findById(req.params.id).select("customer.phone").lean();
    if (!order) {
      res.status(404).json({ error: "order not found" });
      return;
    }
    const score = await fetchCourierScore(order.customer?.phone);
    await OrderModel.updateOne({ _id: order._id }, { $set: { courierScore: score } });
    res.json({ history: await shopHistory(order), score });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

const returnRequestSchema = z.object({ reason: z.string().trim().max(300).optional() });

/** A request that ended this way no longer brings the parcel back. */
const CLOSED_RETURN_STATUSES = ["cancelled"];
/** A request stuck at "sending" this long was cut off and may be made again. */
const RETURN_CLAIM_MS = 2 * 60_000;

function readReturnRequest(response: SteadfastJson) {
  const data = nestedRecord(response, "data") ?? getRecord(response);
  return {
    id: pickString(data, ["id"]),
    status: normalizeCourierStatus(data.status) ?? "pending",
  };
}

// Ask Steadfast to bring a parcel back.
router.post("/orders/:id/return", async (req, res) => {
  const parsed = returnRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "The reason can be up to 300 characters." });
    return;
  }
  const reason = parsed.data.reason || undefined;
  try {
    const now = new Date();
    // Claimed first, like a send, so a double click asks only once.
    const order = await OrderModel.findOneAndUpdate(
      {
        _id: req.params.id,
        courier: { $ne: null },
        $or: [
          { "courier.returnRequest": null },
          { "courier.returnRequest.status": { $in: CLOSED_RETURN_STATUSES } },
          {
            "courier.returnRequest.status": "sending",
            "courier.returnRequest.createdAt": {
              $lt: new Date(now.getTime() - RETURN_CLAIM_MS),
            },
          },
        ],
      },
      { $set: { "courier.returnRequest": { status: "sending", reason, createdAt: now } } },
      { new: false },
    ).lean();
    if (!order) {
      const existing = await OrderModel.findById(req.params.id).select("courier").lean();
      if (!existing) res.status(404).json({ error: "order not found" });
      else if (!existing.courier)
        res.status(400).json({ error: "This order has not been sent to the courier yet." });
      else res.status(409).json({ error: "A return has already been requested for this parcel." });
      return;
    }

    try {
      const { consignmentId, trackingCode, invoice } = order.courier ?? {};
      const result = await steadfastService.createReturnRequest({
        ...(consignmentId
          ? { consignment_id: consignmentId }
          : trackingCode
            ? { tracking_code: trackingCode }
            : { invoice: invoice || order.orderNumber }),
        ...(reason ? { reason } : {}),
      });
      const updated = await OrderModel.findByIdAndUpdate(
        order._id,
        {
          $set: {
            "courier.returnRequest": {
              ...readReturnRequest(result),
              reason,
              createdAt: now,
              updatedAt: new Date(),
            },
          },
        },
        { new: true },
      ).lean();
      res.status(201).json({ order: updated });
    } catch (err) {
      // Put back whatever was there, so the button works again.
      const before = order.courier?.returnRequest;
      await OrderModel.updateOne(
        { _id: order._id },
        before && before.status !== "sending"
          ? { $set: { "courier.returnRequest": before } }
          : { $unset: { "courier.returnRequest": 1 } },
      );
      throw err;
    }
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.post("/orders/:id/return/refresh", async (req, res) => {
  try {
    const order = await OrderModel.findById(req.params.id).select("courier").lean();
    const id = order?.courier?.returnRequest?.id;
    if (!order || !id) {
      res.status(404).json({ error: "No return has been requested for this parcel." });
      return;
    }
    const { status } = readReturnRequest(await steadfastService.getReturnRequest(id));
    const updated = await OrderModel.findByIdAndUpdate(
      order._id,
      {
        $set: {
          "courier.returnRequest.status": status,
          "courier.returnRequest.updatedAt": new Date(),
        },
      },
      { new: true },
    ).lean();
    res.json({ order: updated });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.post("/create-order", async (req, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  try {
    const result = await steadfastService.createOrder(
      parsed.data as SteadfastCreateOrderPayload,
    );
    res.status(201).json({ item: result });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.post("/bulk-create-order", async (req, res) => {
  const parsed = bulkOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  try {
    const payloads = (parsed.data.data ?? parsed.data.orders) as SteadfastCreateOrderPayload[];
    const result = await steadfastService.bulkCreateOrder(payloads);
    res.status(201).json({ item: result, count: payloads.length });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.get("/status/consignment/:id", async (req, res) => {
  try {
    res.json({ item: await steadfastService.getStatusByConsignmentId(req.params.id) });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.get("/status/invoice/:invoice", async (req, res) => {
  try {
    res.json({ item: await steadfastService.getStatusByInvoice(req.params.invoice) });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.get("/status/tracking/:code", async (req, res) => {
  try {
    res.json({ item: await steadfastService.getStatusByTrackingCode(req.params.code) });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.get("/balance", async (_req, res) => {
  try {
    res.json({ item: await steadfastService.getBalance() });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.post("/return-requests", async (req, res) => {
  try {
    res.status(201).json({ item: await steadfastService.createReturnRequest(req.body) });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.get("/return-requests", async (req, res) => {
  try {
    res.json({ item: await steadfastService.getReturnRequests(req.query) });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.get("/return-requests/:id", async (req, res) => {
  try {
    res.json({ item: await steadfastService.getReturnRequest(req.params.id) });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

// Money and the shop's secret token are for admins, not staff.
router.get("/payouts", adminOnlyRequired, async (req, res) => {
  try {
    res.json(await listPayouts(Math.max(1, Number(req.query.page) || 1)));
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.get("/payouts/unpaid", adminOnlyRequired, async (_req, res) => {
  res.json(await unpaidParcels());
});

router.post("/payouts/check-new", adminOnlyRequired, async (_req, res) => {
  try {
    res.json(await checkNewPayouts());
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

router.post("/payouts/:id/check", adminOnlyRequired, async (req, res) => {
  try {
    const status = typeof req.body?.status === "string" ? req.body.status : undefined;
    res.json(await checkPayout(String(req.params.id), { status }));
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

// What to type into Steadfast's panel to switch automatic updates on.
router.get("/webhook", adminOnlyRequired, async (_req, res) => {
  const settings = await SiteSettingsModel.findOne({ key: "global" })
    .select("steadfastMessageAt")
    .lean();
  res.json({
    token: steadfastWebhookToken(),
    lastMessageAt: settings?.steadfastMessageAt ?? null,
  });
});

router.get("/police-stations", async (req, res) => {
  try {
    res.json({ item: await steadfastService.getPoliceStations(req.query) });
  } catch (err) {
    sendSteadfastError(res, err);
  }
});

export default router;
