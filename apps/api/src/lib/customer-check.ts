import { NON_REVENUE_ORDER_STATUSES, OrderModel } from "../models/Order.js";
import {
  normalizeBdPhone,
  steadfastService,
  SteadfastApiError,
  type SteadfastJson,
} from "../services/steadfast.service.js";
import { getRecord, nestedRecord, pickString } from "./courier-sync.js";

export type CourierScore = {
  phone: string;
  /** Share of parcels delivered, 0 to 100. */
  deliveryRatio?: number;
  /** Text, because Steadfast may send a range such as "10-50". */
  parcels?: string;
  delivered?: string;
  cancelled?: string;
  /** Complaints from other sellers. */
  reports?: number;
  level?: string;
  checkedAt: Date;
};

function asNumber(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const number = Number(value.replace(/%$/, "").trim());
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

/** Steadfast has two shapes for this reply, an older and a newer one. */
export function readCourierScore(response: SteadfastJson, phone: string): CourierScore {
  const data = nestedRecord(response, "data") ?? getRecord(response);
  const parcels = pickString(data, ["volume_range", "total_parcels"]);
  const delivered = pickString(data, ["delivered_count", "total_delivered"]);
  const cancelled = pickString(data, ["cancelled_count", "total_cancelled"]);
  const total = asNumber(parcels);
  const done = asNumber(delivered);
  const cancelShare = asNumber(pickString(data, ["cancellation_ratio"]));
  const ratio =
    asNumber(pickString(data, ["delivery_ratio", "success_ratio"])) ??
    (total && done !== undefined ? (done / total) * 100 : undefined);

  if (parcels === undefined && ratio === undefined) {
    throw new SteadfastApiError(
      "Steadfast did not return a delivery score for this number.",
      502,
      response,
    );
  }
  return {
    phone,
    deliveryRatio: ratio === undefined ? undefined : Math.min(100, Math.round(ratio)),
    parcels,
    delivered,
    cancelled: cancelled ?? (cancelShare === undefined ? undefined : `${cancelShare}%`),
    reports: asNumber(pickString(data, ["total_reports"])),
    level: pickString(data, ["level"]),
    checkedAt: new Date(),
  };
}

export async function fetchCourierScore(phone: unknown): Promise<CourierScore> {
  const number = normalizeBdPhone(phone);
  if (!/^01\d{9}$/.test(number)) {
    throw new SteadfastApiError("This is not a full Bangladeshi mobile number.", 422, null);
  }
  return readCourierScore(await steadfastService.getCustomerScore(number), number);
}

/** How this customer's earlier orders with the shop ended. */
export async function shopHistory(order: { _id: unknown; customer?: { phone?: string } | null }) {
  const typed = String(order.customer?.phone ?? "").trim();
  const number = normalizeBdPhone(typed);
  if (!number) return { orders: 0, delivered: 0, failed: 0 };
  const groups = await OrderModel.aggregate<{ _id: string; count: number }>([
    {
      $match: {
        _id: { $ne: order._id },
        "customer.phone": { $in: [typed, number, `88${number}`, `+88${number}`] },
      },
    },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const count = (keep: (status: string) => boolean) =>
    groups.filter((group) => keep(group._id)).reduce((sum, group) => sum + group.count, 0);
  return {
    orders: count(() => true),
    delivered: count((status) => status === "delivered"),
    failed: count((status) => (NON_REVENUE_ORDER_STATUSES as string[]).includes(status)),
  };
}
