import { extractDeliveryStatus } from "./courier-sync.js";
import type { SteadfastJson } from "../services/steadfast.service.js";

/**
 * What a customer may see of an order without proving it is theirs. A phone
 * number is no proof (anyone can type or sign up with someone else's), so the
 * phone, email, address, notes and payment details never leave the server and
 * the name is masked. Staff read the full order through the admin routes.
 */
export const PUBLIC_ORDER_FIELDS =
  "orderNumber customer.name customer.district customer.city items.title items.image items.unitPrice items.quantity items.selectedVariants items.custom subtotal shippingFee discount total dueAmount status courier createdAt updatedAt";

/** "Nasif Uddin" becomes "Na***": enough to recognise your own order. */
export function maskName(name: unknown): string {
  const letters = Array.from(typeof name === "string" ? name.trim() : "");
  return `${letters.slice(0, letters.length > 3 ? 2 : 1).join("")}***`;
}

type StoredOrder = {
  _id?: unknown;
  orderNumber?: string;
  customer?: { name?: string; district?: string; city?: string } | null;
  items?: Array<Record<string, unknown>>;
  courier?: Record<string, unknown> | null;
  [key: string]: unknown;
};

/** Lists what is sent field by field, so a new field stays private by default. */
export function toPublicOrder(order: StoredOrder) {
  const { courier } = order;
  return {
    _id: order._id,
    orderNumber: order.orderNumber,
    customer: {
      name: maskName(order.customer?.name),
      district: order.customer?.district || order.customer?.city || undefined,
    },
    items: (order.items ?? []).map((item) => ({
      title: item.title,
      image: item.image,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      selectedVariants: item.selectedVariants,
      custom: item.custom,
    })),
    subtotal: order.subtotal,
    shippingFee: order.shippingFee,
    discount: order.discount,
    total: order.total,
    dueAmount: order.dueAmount,
    status: order.status,
    // Steadfast's raw reply repeats the recipient's details; send its status only.
    courier: courier
      ? {
          provider: courier.provider,
          invoice: courier.invoice,
          consignmentId: courier.consignmentId,
          trackingCode: courier.trackingCode,
          status:
            courier.status || extractDeliveryStatus(courier.response as SteadfastJson),
          updatedAt: courier.updatedAt,
        }
      : undefined,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}
