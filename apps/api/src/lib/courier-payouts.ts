import { CourierPayoutModel } from "../models/CourierPayout.js";
import { OrderModel } from "../models/Order.js";
import {
  resolveCodAmount,
  steadfastService,
  type SteadfastOrderLike,
} from "../services/steadfast.service.js";
import { getRecord, nestedRecord, normalizeCourierStatus, pickString } from "./courier-sync.js";

/**
 * Steadfast's document names the payout addresses but not the fields in the
 * replies, so every field is looked up under the names it may reasonably have.
 */
function rows(value: unknown, keys: string[]): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.map(getRecord);
  const record = getRecord(value);
  for (const key of keys) {
    if (Array.isArray(record[key])) return (record[key] as unknown[]).map(getRecord);
  }
  // Paginated lists wrap the rows once more: { data: { data: [...] } }.
  for (const key of keys) {
    const inner = nestedRecord(record, key);
    if (inner) return rows(inner, keys);
  }
  return [];
}

function money(record: Record<string, unknown>, keys: string[]): number | undefined {
  const text = pickString(record, keys);
  const amount = text === undefined ? NaN : Number(text.replace(/,/g, ""));
  return Number.isFinite(amount) ? amount : undefined;
}

export type Payout = { id: string; amount?: number; status?: string; paidAt?: string };

function readPayout(record: Record<string, unknown>): Payout {
  return {
    id: pickString(record, ["id", "payment_id"]) ?? "",
    amount: money(record, ["amount", "total_amount", "net_amount", "paid_amount", "payable"]),
    status: normalizeCourierStatus(pickString(record, ["status", "payment_status"])),
    paidAt: pickString(record, ["paid_at", "payment_date", "date", "created_at"]),
  };
}

/** One page of payouts, newest first as Steadfast lists them. */
export async function listPayouts(page: number) {
  const response = await steadfastService.getPayments({ page });
  const payouts = rows(response, ["data", "payments", "items"])
    .map(readPayout)
    .filter((payout) => payout.id);
  // The page numbers sit beside the rows: at the top, or one level down.
  const root = getRecord(response);
  const pager = Array.isArray(root.data) ? root : (nestedRecord(root, "data") ?? root);
  const hasMore =
    Boolean(pager.next_page_url) ||
    Number(pager.current_page ?? 0) < Number(pager.last_page ?? 0);
  const checked = await CourierPayoutModel.find({
    payoutId: { $in: payouts.map((payout) => payout.id) },
  }).lean();
  const byId = new Map(checked.map((entry) => [entry.payoutId, entry]));
  return {
    hasMore,
    items: payouts.map((payout) => {
      const entry = byId.get(payout.id);
      return {
        ...payout,
        // Its status moved on since, so its parcels may have too.
        checked: Boolean(entry) && (entry?.status ?? undefined) === payout.status,
        parcels: entry?.parcels as number | undefined,
        problems: entry?.problems as number | undefined,
      };
    }),
  };
}

type CourierOrder = SteadfastOrderLike & {
  courier?: { codAmount?: number; response?: unknown; consignmentId?: string; invoice?: string } | null;
};

/** The cash Steadfast was asked to collect for an order. */
export function askedAmount(order: CourierOrder): number {
  const sent = nestedRecord(order.courier?.response, "consignment");
  return (
    order.courier?.codAmount ??
    (sent ? money(sent, ["cod_amount"]) : undefined) ??
    resolveCodAmount(order)
  );
}

export type PayoutParcel = {
  consignmentId?: string;
  invoice?: string;
  status?: string;
  cod?: number;
  charge?: number;
  orderId?: string;
  orderNumber?: string;
  customerName?: string;
  asked?: number;
  /** "no_order": not one of ours. "short": less cash than was asked for. */
  problem?: "no_order" | "short";
};

/** Open a payout, match its parcels to orders, and remember which are paid. */
export async function checkPayout(id: string, listed: Partial<Payout> = {}) {
  const response = await steadfastService.getPaymentById(id);
  const root =
    nestedRecord(response, "payment") ?? nestedRecord(response, "data") ?? getRecord(response);
  const parcelKeys = ["consignments", "parcels", "items"];
  const found = rows(root, parcelKeys);
  const list = found.length > 0 ? found : rows(response, parcelKeys);
  const opened = readPayout(root);
  const payout = {
    id,
    amount: opened.amount ?? listed.amount,
    status: opened.status ?? listed.status,
    paidAt: opened.paidAt ?? listed.paidAt,
  };
  const paidAt = new Date(payout.paidAt ?? "");
  const payoutAt = Number.isNaN(paidAt.getTime()) ? new Date() : paidAt;

  const parcels: PayoutParcel[] = list.map((row) => ({
    consignmentId: pickString(row, ["consignment_id", "id"]),
    invoice: pickString(row, ["invoice"]),
    status: normalizeCourierStatus(pickString(row, ["status", "delivery_status"])),
    cod: money(row, ["cod_amount", "collected_amount", "amount"]),
    charge: money(row, ["delivery_charge", "shipping_charge", "charge"]),
  }));

  const ids = parcels.flatMap((parcel) => parcel.consignmentId ?? []);
  const invoices = parcels.flatMap((parcel) => parcel.invoice ?? []);
  const orders = await OrderModel.find({
    $or: [
      { "courier.consignmentId": { $in: ids } },
      { orderNumber: { $in: invoices } },
    ],
  }).lean();
  const byConsignment = new Map(orders.map((order) => [order.courier?.consignmentId, order]));
  const byNumber = new Map(orders.map((order) => [order.orderNumber, order]));

  const stamps = [];
  for (const parcel of parcels) {
    const order =
      (parcel.consignmentId && byConsignment.get(parcel.consignmentId)) ||
      (parcel.invoice && byNumber.get(parcel.invoice));
    if (!order) {
      parcel.problem = "no_order";
      continue;
    }
    parcel.orderId = String(order._id);
    parcel.orderNumber = order.orderNumber;
    parcel.customerName = order.customer?.name;
    parcel.asked = askedAmount(order as CourierOrder);
    // A cancelled or part-delivered parcel is expected to bring in less.
    const fullyDelivered = !parcel.status || parcel.status === "delivered";
    if (fullyDelivered && parcel.cod !== undefined && parcel.cod < parcel.asked) {
      parcel.problem = "short";
    }
    if (order.courier) {
      stamps.push({
        updateOne: {
          filter: { _id: order._id },
          update: {
            $set: {
              "courier.payoutId": id,
              "courier.payoutAt": payoutAt,
              ...(parcel.cod !== undefined ? { "courier.payoutAmount": parcel.cod } : {}),
              ...(parcel.charge !== undefined
                ? { "courier.deliveryCharge": parcel.charge }
                : {}),
            },
          },
        },
      });
    }
  }
  if (stamps.length > 0) await OrderModel.bulkWrite(stamps);

  const problems = parcels.filter((parcel) => parcel.problem).length;
  await CourierPayoutModel.updateOne(
    { payoutId: id },
    {
      $set: {
        status: listed.status ?? payout.status,
        parcels: parcels.length,
        problems,
        amount: payout.amount,
        paidAt: payoutAt,
        cashCollected: parcels.reduce((sum, parcel) => sum + (parcel.cod ?? 0), 0),
        charges: parcels.reduce((sum, parcel) => sum + (parcel.charge ?? 0), 0),
        checkedAt: new Date(),
      },
    },
    { upsert: true },
  );
  return { payout, parcels, problems };
}

/** How many payouts one request may open, so it answers within a minute or so. */
const CHECK_AT_ONCE = 10;
const MAX_PAGES = 20;

/** Match payouts that have not been matched yet, a few at a time. */
export async function checkNewPayouts() {
  const waiting: Payout[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const list = await listPayouts(page);
    waiting.push(...list.items.filter((payout) => !payout.checked));
    if (!list.hasMore) break;
  }
  const batch = waiting.slice(0, CHECK_AT_ONCE);
  for (const payout of batch) await checkPayout(payout.id, payout);
  return { checked: batch.length, remaining: waiting.length - batch.length };
}

/** Delivered cash parcels that no matched payout has included. */
export async function unpaidParcels() {
  const orders = await OrderModel.find({
    "courier.status": "delivered",
    "courier.payoutId": null,
  })
    .select(
      "orderNumber customer.name status courier courierCodAmount dueAmount remaining total statusChangedAt createdAt",
    )
    .sort({ createdAt: 1 })
    .limit(500)
    .lean();
  const items = orders
    .map((order) => ({
      _id: String(order._id),
      orderNumber: order.orderNumber as string,
      customerName: order.customer?.name as string | undefined,
      amount: (order.courier?.collectedAmount as number | undefined) ?? askedAmount(order as CourierOrder),
      deliveredAt: order.courier?.statusEventAt ?? order.statusChangedAt ?? order.createdAt,
    }))
    .filter((order) => order.amount > 0);
  return { items, total: items.reduce((sum, order) => sum + order.amount, 0) };
}
