import type { OrderStatus } from "@/types/shared";

/** Order statuses in the customer's words. The admin's own are ORDER_STATUS_LABELS. */
export const CUSTOMER_STATUS_LABELS: Record<OrderStatus, string> = {
  confirmed: "Confirmed",
  called_confirmed: "Confirmed by phone",
  called_no_answer: "Awaiting your confirmation",
  waiting_stock: "Waiting on stock",
  exchange: "Exchange on the way",
  delivered: "Delivered",
  returned: "Returned",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

/** Orders that stopped before delivery: the progress rail does not apply. */
export const CLOSED_MESSAGES: Partial<Record<OrderStatus, string>> = {
  cancelled: "This order was cancelled, so it was never handed to the courier.",
  refunded: "This order was refunded.",
  returned: "This parcel came back to us instead of being delivered.",
};
