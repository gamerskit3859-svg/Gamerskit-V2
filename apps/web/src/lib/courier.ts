import { TERMINAL_ORDER_STATUSES, type Order } from "@/types/shared";

export function getCourierStatusText(courier: Order["courier"]): string {
  if (!courier) return "Not sent";
  const responseStatus = getStatusFromResponse(courier.response);
  return (
    courier.deliveryStatus ||
    courier.courierStatus ||
    courier.status ||
    responseStatus ||
    "Sent"
  );
}

/**
 * Steadfast delivery states in the customer's words. Anything unmapped (they
 * add states over time) is prettified rather than dropped, so a new code shows
 * as "In review" instead of "in_review".
 */
const COURIER_STATUS_LABELS: Record<string, string> = {
  pending: "Received by courier",
  in_review: "Being reviewed by the courier",
  hold: "On hold at the courier",
  delivered: "Delivered",
  partial_delivered: "Partially delivered",
  cancelled: "Cancelled at the courier",
  unknown: "Awaiting the next courier update",
  delivered_approval_pending: "Delivered, awaiting confirmation",
  partial_delivered_approval_pending: "Partially delivered, awaiting confirmation",
  cancelled_approval_pending: "Cancellation pending confirmation",
  unknown_approval_pending: "Awaiting the next courier update",
};

/** Turn a raw courier state into something a customer can read. */
export function formatCourierStatus(value: string): string {
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const mapped = COURIER_STATUS_LABELS[key];
  if (mapped) return mapped;
  const words = key.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : value;
}

const PROBLEM_STATUSES = new Set([
  "cancelled",
  "cancelled_approval_pending",
  "partial_delivered",
  "partial_delivered_approval_pending",
]);

/** Not sent yet, and still going ahead. */
export function canSendToCourier(order: Pick<Order, "courier" | "status">): boolean {
  return !order.courier && !TERMINAL_ORDER_STATUSES.includes(order.status);
}

/** The courier brought the parcel (or part of it) back and the order is still open. */
export function needsSettling(order: Pick<Order, "courier" | "status">): boolean {
  return (
    PROBLEM_STATUSES.has(order.courier?.status ?? "") &&
    !TERMINAL_ORDER_STATUSES.includes(order.status)
  );
}

/** A courier score in a few words, or null when there is none for this number. */
export function describeScore(
  order: Pick<Order, "courierScore" | "customer">,
): { label: string; tone: "neutral" | "success" | "warning" | "danger" } | null {
  const score = order.courierScore;
  if (!score) return null;
  // Looked up before the order's phone number was corrected.
  const digits = (value?: string) => (value ?? "").replace(/\D/g, "").slice(-10);
  if (score.phone && digits(score.phone) !== digits(order.customer?.phone)) return null;
  if (score.parcels === "0" || score.deliveryRatio === undefined) {
    return { label: "New to Steadfast", tone: "neutral" };
  }
  const label = `${score.deliveryRatio}% delivered`;
  if (score.deliveryRatio < 60 || (score.reports ?? 0) > 0) return { label, tone: "danger" };
  return { label, tone: score.deliveryRatio < 80 ? "warning" : "success" };
}

export function getStatusFromResponse(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  const data = asRecord(record.data) || asRecord(record.consignment) || asRecord(record.result);
  const candidate = data || record;
  const status =
    pickString(candidate, ["delivery_status", "status", "current_status"]) ||
    pickString(record, ["delivery_status", "status", "current_status"]);
  return status;
}

export function getBalanceAmount(value: unknown): number | null {
  const record = asRecord(value);
  if (!record) return null;
  const data = asRecord(record.data) || record;
  const raw =
    data.balance ??
    data.current_balance ??
    data.currentBalance ??
    data.amount ??
    record.balance;
  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : null;
}

/**
 * Steadfast's public tracking page for a parcel, or null when it has none.
 *
 * Its links hold a private code of 20 to 64 characters, which Steadfast texts to
 * the customer. The short code its API gives us (like "15BAEB8A") only opens
 * "This link is not available", so there is no link to offer for it.
 */
export function getCourierTrackUrl(trackingCode?: string): string | null {
  if (!trackingCode || !/^[\w-]{20,64}$/.test(trackingCode)) return null;
  return `https://steadfast.com.bd/tl/${trackingCode}`;
}

/** Shown to customers in place of that link. */
export const COURIER_SMS_HINT =
  "For live tracking, open the link in the SMS from Steadfast.";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function pickString(
  record: Record<string, unknown> | null,
  keys: string[],
): string | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number") return String(value);
  }
  return null;
}
