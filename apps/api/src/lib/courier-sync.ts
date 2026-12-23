import {
  OrderModel,
  TERMINAL_ORDER_STATUSES,
  type OrderStatus,
} from "../models/Order.js";
import {
  steadfastService,
  type SteadfastJson,
} from "../services/steadfast.service.js";

/**
 * Courier status plumbing shared by the admin sync endpoints and the public
 * order-tracking endpoints. Both need to read the same fields out of
 * Steadfast's loosely shaped responses and write them back the same way, so
 * the logic lives here rather than in either route file.
 */

export function getRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

export function nestedRecord(
  value: unknown,
  key: string,
): Record<string, unknown> | null {
  const nested = getRecord(value)[key];
  if (typeof nested !== "object" || nested === null) return null;
  const record = nested as Record<string, unknown>;
  return Object.keys(record).length > 0 ? record : null;
}

export function pickString(
  record: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number") return String(value);
  }
  return undefined;
}

/**
 * Pull the real delivery state out of a status response.
 *
 * Order matters: Steadfast's status endpoints return an HTTP-style numeric
 * `status` (200) right next to the actual `delivery_status`, so `delivery_status`
 * is preferred and any all-digits value is rejected outright — otherwise every
 * sync would persist "200" as the courier status.
 */
export function extractDeliveryStatus(
  response: SteadfastJson,
): string | undefined {
  const root = getRecord(response);
  const nested =
    nestedRecord(response, "data") ??
    nestedRecord(response, "consignment") ??
    nestedRecord(response, "result");

  for (const candidate of [nested, root]) {
    if (!candidate) continue;
    const value = pickString(candidate, [
      "delivery_status",
      "current_status",
      "status",
    ]);
    if (value && !/^\d+$/.test(value.trim())) return value.trim();
  }
  return undefined;
}

export type CourierIdentifiers = {
  orderNumber?: string;
  courier?: {
    consignmentId?: string;
    trackingCode?: string;
    invoice?: string;
  } | null;
};

/** Whether the parcel is far enough along for the courier to know about it. */
export function hasCourierIdentifier(order: CourierIdentifiers): boolean {
  const courier = order.courier;
  return Boolean(courier?.consignmentId || courier?.trackingCode || courier?.invoice);
}

/** Fetch the live status for one order, using whichever identifier it carries. */
export async function fetchCourierStatus(
  order: CourierIdentifiers,
): Promise<SteadfastJson> {
  const courier = order.courier;
  if (courier?.consignmentId) {
    return steadfastService.getStatusByConsignmentId(String(courier.consignmentId));
  }
  if (courier?.trackingCode) {
    return steadfastService.getStatusByTrackingCode(String(courier.trackingCode));
  }
  const invoice = courier?.invoice || order.orderNumber;
  if (invoice) return steadfastService.getStatusByInvoice(String(invoice));
  throw new Error("Courier tracking identifiers are missing for this order.");
}

/** "Partial Delivered" and "partial_delivered" are the same Steadfast status. */
export function normalizeCourierStatus(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_") || undefined;
}

/**
 * The parcel came back, or part of it did, so a person has to settle the order.
 * The order itself is left alone: it keeps counting as a sale until then.
 */
export const COURIER_PROBLEM_STATUSES = [
  "cancelled",
  "cancelled_approval_pending",
  "partial_delivered",
  "partial_delivered_approval_pending",
];

/** Orders the courier could not fully deliver and nobody has settled yet. */
export const COURIER_PROBLEM_FILTER = {
  "courier.status": { $in: COURIER_PROBLEM_STATUSES },
  status: { $nin: TERMINAL_ORDER_STATUSES },
};

const FINAL_COURIER_STATUSES = ["delivered", "partial_delivered", "cancelled"];

/**
 * Close the order once the courier has delivered it.
 *
 * Only an exact "delivered" does this, and only on an open order: someone may
 * since have marked it returned, and a late courier message must not undo that.
 * Matching on the status we read keeps two messages at once from logging twice.
 */
async function closeIfDelivered(
  order: { _id: unknown; status?: string },
  courierStatus: string | undefined,
  at: Date,
): Promise<void> {
  if (courierStatus !== "delivered") return;
  if (TERMINAL_ORDER_STATUSES.includes(order.status as OrderStatus)) return;
  await OrderModel.updateOne(
    { _id: order._id, status: order.status },
    {
      // Stamped the same way an admin change is, so "changed 10m ago" reads
      // the same whether a human or the courier moved it.
      $set: { status: "delivered", statusChangedAt: at },
      $push: {
        statusHistory: { at, from: order.status, to: "delivered", via: "courier" },
      },
    },
  );
}

/**
 * Persist a freshly fetched courier status onto the order.
 *
 * Writes through dotted paths so the rest of the courier subdocument
 * (consignment id, tracking code, invoice, createdAt) survives untouched.
 */
export async function persistCourierStatus(
  order: { _id: unknown; status?: string; courier?: { status?: string } | null },
  response: SteadfastJson,
) {
  const deliveryStatus = normalizeCourierStatus(extractDeliveryStatus(response));
  const now = new Date();
  await closeIfDelivered(order, deliveryStatus, now);
  const updated = await OrderModel.findByIdAndUpdate(
    order._id,
    {
      $set: {
        "courier.response": response,
        "courier.updatedAt": now,
        ...(deliveryStatus ? { "courier.status": deliveryStatus } : {}),
      },
    },
    { new: true },
  ).lean();

  return { order: updated, deliveryStatus };
}

/** Steadfast writes "2026-12-24 18:05:00" in Bangladesh time, without saying so. */
function parseEventTime(value: unknown): Date {
  const now = new Date();
  if (typeof value !== "string" || !value.trim()) return now;
  const text = value.trim();
  const local = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(text);
  const at = new Date(local ? `${text.replace(" ", "T")}+06:00` : text);
  return Number.isNaN(at.getTime()) || at > now ? now : at;
}

function asMoney(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : undefined;
}

/**
 * Apply a message Steadfast pushed to us. Returns false when it is about a
 * parcel we do not know, e.g. one made by hand in Steadfast's own panel.
 *
 * Messages can arrive twice or out of order, so a repeat adds nothing and an
 * older status never replaces a newer one.
 */
export async function applyCourierMessage(body: unknown): Promise<boolean> {
  const message = getRecord(body);
  const consignmentId = pickString(message, ["consignment_id"]);
  const invoice = pickString(message, ["invoice"]);
  const byConsignment = consignmentId
    ? await OrderModel.findOne({ "courier.consignmentId": consignmentId }).lean()
    : null;
  // By order number only when no other parcel is on record for that order.
  const order =
    byConsignment ??
    (invoice
      ? await OrderModel.findOne({
          orderNumber: invoice,
          "courier.consignmentId": null,
        }).lean()
      : null);
  if (!order) return false;

  const at = parseEventTime(message.updated_at);
  const text = (pickString(message, ["tracking_message"]) ?? "").slice(0, 500);
  // A tracking update carries no status of the parcel, only a line of text.
  const status =
    message.notification_type === "tracking_update"
      ? undefined
      : normalizeCourierStatus(message.status);

  const previous = order.courier;
  const isOlder = previous?.statusEventAt && at < new Date(previous.statusEventAt);
  const reopens =
    FINAL_COURIER_STATUSES.includes(previous?.status ?? "") &&
    !FINAL_COURIER_STATUSES.includes(status ?? "");
  const accepted = status && !isOlder && !reopens ? status : undefined;
  const collected = accepted ? asMoney(message.cod_amount) : undefined;
  const charge = accepted ? asMoney(message.delivery_charge) : undefined;

  await closeIfDelivered(order, accepted, new Date());
  await OrderModel.updateOne(
    { _id: order._id },
    {
      $set: {
        "courier.updatedAt": new Date(),
        ...(previous
          ? {}
          : {
              "courier.provider": "steadfast",
              "courier.invoice": invoice,
              "courier.createdAt": at,
            }),
        ...(consignmentId ? { "courier.consignmentId": consignmentId } : {}),
        ...(accepted
          ? { "courier.status": accepted, "courier.statusEventAt": at }
          : {}),
        ...(collected !== undefined ? { "courier.collectedAmount": collected } : {}),
        ...(charge !== undefined ? { "courier.deliveryCharge": charge } : {}),
      },
    },
  );
  if (text || status) {
    await OrderModel.updateOne(
      {
        _id: order._id,
        "courier.events": {
          $not: { $elemMatch: { at, message: text, ...(status ? { status } : {}) } },
        },
      },
      {
        $push: {
          "courier.events": {
            $each: [{ at, message: text, ...(status ? { status } : {}) }],
            $sort: { at: 1 },
            $slice: -40,
          },
        },
      },
    );
  }
  return true;
}
