import { CourierPayoutModel } from "../models/CourierPayout.js";
import { DamagedItemModel } from "../models/DamagedItem.js";
import {
  NON_REVENUE_ORDER_STATUSES,
  OrderModel,
  TERMINAL_ORDER_STATUSES,
} from "../models/Order.js";
import { ProductModel } from "../models/Product.js";
import type { DateRangeFilter } from "./timezone.js";
import { askedAmount, unpaidParcels } from "./courier-payouts.js";
import type { SteadfastOrderLike } from "../services/steadfast.service.js";

type Line = { productId?: unknown; title: string; quantity: number; unitCost?: number | null };
type MoneyOrder = Omit<SteadfastOrderLike, "items"> & {
  _id: unknown;
  orderNumber: string;
  status: string;
  items: Line[];
  paidAmount?: number;
  paymentStatus?: string;
  courier?: { payoutAmount?: number; deliveryCharge?: number; codAmount?: number } | null;
};

const sum = <T>(rows: T[], pick: (row: T) => number | undefined | null) =>
  rows.reduce((total, row) => total + (pick(row) ?? 0), 0);

/** Orders whose money went back to the customer, or never came. */
const NOT_PAID = ["cancelled", "refunded"];

/** Cash for an order the shop delivered itself, once someone marked it paid. */
const cashInHand = (order: MoneyOrder) =>
  order.courier ? 0 : Math.max(0, (order.total ?? 0) - (order.paidAmount ?? 0));

/**
 * The shop's books by money that really arrived: Steadfast's payouts, plus what
 * customers paid directly. An order is income once Steadfast has paid it out,
 * not the day it is placed.
 */
export async function getSteadfastMoney(range: Required<DateRangeFilter>) {
  const [payouts, paidOut, paidDirectly, handDelivered, damaged] = await Promise.all([
    CourierPayoutModel.find({ paidAt: range }).sort({ paidAt: 1 }).lean(),
    OrderModel.find({ "courier.payoutAt": range }).lean<MoneyOrder[]>(),
    // Advances and full payments by bKash and the like never pass through the
    // courier. There is no paid-on date, so the day of the order stands in. An
    // advance stays with the shop when the parcel comes back.
    OrderModel.find({
      createdAt: range,
      paidAmount: { $gt: 0 },
      status: { $nin: NOT_PAID },
    }).lean<MoneyOrder[]>(),
    OrderModel.find({
      courier: null,
      status: "delivered",
      paymentStatus: "paid",
      $or: [{ statusChangedAt: range }, { statusChangedAt: null, createdAt: range }],
    }).lean<MoneyOrder[]>(),
    DamagedItemModel.aggregate<{ cost: number }>([
      { $match: { createdAt: range } },
      { $group: { _id: null, cost: { $sum: "$totalCost" } } },
    ]),
  ]);

  // Each order's goods are counted once. With cash to collect, that is when the
  // parcel's payout arrives; paid in full up front, the day it was placed.
  const paidUpFront = (order: MoneyOrder) =>
    askedAmount(order) === 0 && (order.paidAmount ?? 0) > 0;
  const kept = (order: MoneyOrder) => !NON_REVENUE_ORDER_STATUSES.includes(order.status as never);
  const byHand = handDelivered.filter((order) => cashInHand(order) > 0);
  const soldOrders = [
    ...paidOut.filter((order) => kept(order) && !paidUpFront(order)),
    ...paidDirectly.filter((order) => kept(order) && paidUpFront(order)),
    ...byHand,
  ];
  const productIds = soldOrders.flatMap((order) =>
    order.items.flatMap((line) => (line.productId ? [line.productId] : [])),
  );
  const products = await ProductModel.find({ _id: { $in: productIds } })
    .select("buyingPrice")
    .lean();
  const costOf = new Map(products.map((p) => [String(p._id), Number(p.buyingPrice) || 0]));
  const noBuyingPrice = new Set<string>();
  let costOfGoods = 0;
  for (const line of soldOrders.flatMap((order) => order.items)) {
    const cost = line.unitCost ?? costOf.get(String(line.productId)) ?? 0;
    if (cost === 0) noBuyingPrice.add(line.title);
    costOfGoods += cost * line.quantity;
  }

  const fromSteadfast = sum(payouts, (p) => p.amount ?? (p.cashCollected ?? 0) - (p.charges ?? 0));
  const directPayments = sum(paidDirectly, (order) => order.paidAmount) + sum(byHand, cashInHand);
  const damagedCost = damaged[0]?.cost ?? 0;
  const moneyIn = fromSteadfast + directPayments;
  return {
    moneyIn: {
      fromSteadfast,
      paidDirectlyByCustomers: directPayments,
      total: moneyIn,
    },
    steadfast: {
      payouts: payouts.length,
      cashCollected: sum(payouts, (p) => p.cashCollected),
      courierCharges: sum(payouts, (p) => p.charges),
      parcels: sum(payouts, (p) => p.parcels),
      parcelsToLookAt: sum(payouts, (p) => p.problems),
      ordersPaidOut: paidOut.length,
      payoutsWithoutAmount: payouts.filter((p) => p.amount == null).length,
    },
    costOfGoods,
    damagedCost,
    /** Before ads, salaries and the like. */
    leftAfterGoods: moneyIn - costOfGoods - damagedCost,
    productsWithoutBuyingPrice: [...noBuyingPrice].slice(0, 30),
  };
}

/** What the goods on the shelf cost to buy. */
export async function getStockValue() {
  const held = await ProductModel.find({ stock: { $gt: 0 } })
    .select("title stock buyingPrice")
    .lean();
  return {
    value: sum(held, (product) => product.stock * (Number(product.buyingPrice) || 0)),
    units: sum(held, (product) => product.stock),
    withoutBuyingPrice: held.filter((product) => !product.buyingPrice).length,
  };
}

/** Money that is not here yet: delivered but unpaid, and still on the road. */
export async function getMoneyOnTheWay() {
  const [unpaid, onTheRoad] = await Promise.all([
    unpaidParcels(),
    OrderModel.find({
      "courier.consignmentId": { $exists: true, $ne: null },
      "courier.payoutId": null,
      "courier.status": { $nin: ["delivered", "partial_delivered", "cancelled"] },
      status: { $nin: TERMINAL_ORDER_STATUSES },
    }).lean<MoneyOrder[]>(),
  ]);
  return {
    deliveredNotPaid: { parcels: unpaid.items.length, amount: unpaid.total },
    outForDelivery: { parcels: onTheRoad.length, amount: sum(onTheRoad, askedAmount) },
  };
}
