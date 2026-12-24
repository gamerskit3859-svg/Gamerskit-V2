import mongoose from "mongoose";
import { OrderModel, TERMINAL_ORDER_STATUSES } from "../models/Order.js";
import {
  mapGamersKitOrderToSteadfast,
  steadfastService,
  SteadfastApiError,
  type SteadfastJson,
  type SteadfastOrderLike,
} from "../services/steadfast.service.js";
import {
  extractDeliveryStatus,
  getRecord,
  nestedRecord,
  normalizeCourierStatus,
  pickString,
} from "./courier-sync.js";

/** A claim older than this was left by a request that died; it may be retaken. */
const CLAIM_MS = 2 * 60_000;

function extractCourierFields(response: SteadfastJson) {
  const candidate =
    nestedRecord(response, "consignment") ??
    nestedRecord(response, "data") ??
    nestedRecord(response, "result") ??
    getRecord(response);
  return {
    consignmentId: pickString(candidate, [
      "consignment_id",
      "consignmentId",
      "consignmentID",
      "cid",
      "id",
    ]),
    trackingCode: pickString(candidate, [
      "tracking_code",
      "trackingCode",
      "tracking_number",
      "trackingNumber",
    ]),
    status: extractDeliveryStatus(response),
  };
}

/**
 * Create the Steadfast parcel for an order, once.
 *
 * The order is claimed first, so a double click or two people at two screens
 * cannot make two parcels. It is only saved as sent when Steadfast confirms the
 * parcel: by returning its number, or, when the answer was lost on the way, by
 * recognising the order number afterwards.
 */
export async function sendOrderToCourier(orderId: string) {
  if (!mongoose.isValidObjectId(orderId)) {
    throw new SteadfastApiError("order not found", 404, null);
  }
  const now = new Date();
  const order = await OrderModel.findOneAndUpdate(
    {
      _id: orderId,
      courier: null,
      status: { $nin: TERMINAL_ORDER_STATUSES },
      $or: [
        { courierSendingAt: null },
        { courierSendingAt: { $lt: new Date(now.getTime() - CLAIM_MS) } },
      ],
    },
    { $set: { courierSendingAt: now } },
    { new: true },
  ).lean();

  if (!order) {
    const existing = await OrderModel.findById(orderId).select("courier status").lean();
    if (!existing) throw new SteadfastApiError("order not found", 404, null);
    if (!existing.courier && TERMINAL_ORDER_STATUSES.includes(existing.status)) {
      throw new SteadfastApiError(
        `This order is ${existing.status}, so there is nothing to send.`,
        409,
        null,
      );
    }
    throw new SteadfastApiError(
      existing.courier
        ? "This order has already been sent to Steadfast."
        : "This order is being sent right now. Refresh in a moment.",
      409,
      null,
    );
  }

  const payload = mapGamersKitOrderToSteadfast(order as SteadfastOrderLike);
  const save = (courier: Record<string, unknown>) =>
    OrderModel.findByIdAndUpdate(
      orderId,
      {
        $set: {
          courier: {
            provider: "steadfast",
            invoice: payload.invoice,
            codAmount: payload.cod_amount,
            createdAt: now,
            updatedAt: new Date(),
            ...courier,
          },
        },
        $unset: { courierSendingAt: 1 },
      },
      { new: true },
    ).lean();

  let failure: unknown;
  try {
    const result = await steadfastService.createOrder(payload);
    const fields = extractCourierFields(result);
    if (fields.consignmentId || fields.trackingCode) {
      return { item: result, order: await save({ ...fields, response: result }) };
    }
    failure = new SteadfastApiError(
      "Steadfast did not confirm the parcel, so the order is not marked as sent. Try again.",
      502,
      result,
      "network",
    );
  } catch (err) {
    failure = err;
  }

  // The parcel may exist even so: the answer was lost, or this is a retry and
  // Steadfast refuses the order number because it already has it.
  if (failure instanceof SteadfastApiError && failure.kind !== "setup") {
    try {
      const found = await steadfastService.getStatusByInvoice(payload.invoice);
      const status = normalizeCourierStatus(extractDeliveryStatus(found));
      if (status && status !== "unknown") {
        return { item: found, order: await save({ status, response: found }) };
      }
    } catch {
      // Not there either: report the first problem.
    }
  }

  await OrderModel.updateOne({ _id: orderId }, { $unset: { courierSendingAt: 1 } });
  throw failure;
}
