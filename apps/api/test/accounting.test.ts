import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { tokenOf as token, usePeople } from "./helpers/people.js";
import { createApp } from "../src/app.js";
import { getMoneyNow } from "../src/lib/accounting.js";
import { fillMissingCosts } from "../src/lib/costs.js";
import { addDueExpenses, dayInMonth, monthAfter } from "../src/lib/expenses.js";
import { addDhakaCalendarDays, dhakaDayStartUtc, dhakaOrderDateKey } from "../src/lib/timezone.js";
import { AccountingOverrideModel } from "../src/models/AccountingOverride.js";
import { CourierPayoutModel } from "../src/models/CourierPayout.js";
import { ExpenseModel, MonthlyExpenseModel } from "../src/models/Expense.js";
import { OrderModel } from "../src/models/Order.js";
import { ProductModel } from "../src/models/Product.js";
import { getGrossProfit } from "../src/services/sales.service.js";

useTestDb();
usePeople();

let shop: Server;
let origin: string;
const today = dhakaOrderDateKey();

beforeAll(() => {
  shop = createApp().listen(0);
  origin = `http://localhost:${(shop.address() as AddressInfo).port}`;
});
afterAll(() => {
  shop?.close();
});

async function call(
  method: string,
  path: string,
  body?: unknown,
  role: "admin" | "staff" | null = "admin",
) {
  const res = await fetch(`${origin}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(role ? { Authorization: `Bearer ${token(role)}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}
const accounts = async (from: string, to: string) =>
  (await call("GET", `/api/admin/accounting?from=${from}&to=${to}`)).data;

const category = new mongoose.Types.ObjectId();
let car: { _id: unknown };
beforeEach(async () => {
  car = await ProductModel.create({
    category,
    slug: "car",
    title: "Drift Car",
    price: 2500,
    buyingPrice: 1500,
    stock: 10,
  });
});

let seq = 0;
function order(extra: object = {}) {
  seq += 1;
  return OrderModel.create({
    orderNumber: `A-${seq}`,
    customer: { name: "Test", phone: "01700000000", address: "Dhaka" },
    items: [{ productId: car._id, title: "Drift Car", unitPrice: 2500, quantity: 1 }],
    subtotal: 2500,
    total: 2500,
    dueAmount: 2500,
    ...extra,
  });
}
const checkout = (extra: object = {}) => ({
  customer: { name: "Rahim", phone: "01711222333", address: "Mirpur", district: "Dhaka" },
  items: [{ productId: String(car._id), title: "x", unitPrice: 1, quantity: 2, unitCost: 1 }],
  ...extra,
});

describe("what an order's goods cost", () => {
  it("is noted when the order is placed and never sent to the shopper", async () => {
    const res = await call("POST", "/api/orders", checkout(), null);
    expect(res.status).toBe(201);
    expect(JSON.stringify(res.data)).not.toContain("unitCost");
    expect(res.data.order).toMatchObject({
      total: expect.any(Number),
      items: [{ title: "Drift Car", quantity: 2 }],
    });
    expect((await OrderModel.findOne().lean()).items[0].unitCost).toBe(1500);
    const track = await call(
      "GET",
      `/api/orders/track/${res.data.order.orderNumber}`,
      undefined,
      null,
    );
    expect(JSON.stringify(track.data)).not.toContain("unitCost");
  });

  it("stays the same when the buying price changes, also through an edit", async () => {
    const { data } = await call("POST", "/api/orders", checkout(), null);
    await ProductModel.updateOne({ _id: car._id }, { buyingPrice: 1900 });
    expect((await getGrossProfit()).grossCost).toBe(3000);
    const other = await ProductModel.create({
      category,
      slug: "bat",
      title: "Battery",
      price: 500,
      buyingPrice: 200,
      stock: 5,
    });
    const edit = await call("PUT", `/api/orders/${data.order._id}`, {
      customer: checkout().customer,
      items: [
        { productId: String(car._id), title: "Drift Car", unitPrice: 2500, quantity: 3 },
        { productId: String(other._id), title: "Battery", unitPrice: 500, quantity: 1 },
        { title: "Gift wrap", unitPrice: 50, quantity: 1, custom: true },
      ],
      shippingFee: 0,
      discount: 0,
      paymentMethod: "cod",
    });
    expect(edit.data.order.items.map((line: { unitCost?: number }) => line.unitCost)).toEqual([
      1500,
      200,
      undefined,
    ]);
  });

  it("is filled in for older orders once, and waits while there is no buying price", async () => {
    const unknown = await ProductModel.create({
      category,
      slug: "new",
      title: "New",
      price: 100,
      stock: 1,
    });
    await order({
      items: [
        { productId: car._id, title: "Drift Car", unitPrice: 2500, quantity: 1 },
        { productId: unknown._id, title: "New", unitPrice: 100, quantity: 1 },
      ],
    });
    const costs = async () =>
      (await OrderModel.findOne().lean()).items.map((l: { unitCost?: number }) => l.unitCost);
    const { updatedAt } = await OrderModel.findOne().lean();
    await fillMissingCosts();
    expect(await costs()).toEqual([1500, undefined]);
    expect((await OrderModel.findOne().lean()).updatedAt).toEqual(updatedAt);
    await ProductModel.updateMany({}, { buyingPrice: 60 });
    await fillMissingCosts();
    expect(await costs()).toEqual([1500, 60]);
  });
});

describe("expenses", () => {
  it("keeps staff and strangers out", async () => {
    for (const path of ["?from=2026-01-01&to=2026-01-31", "/money"]) {
      expect((await call("GET", `/api/admin/accounting${path}`, undefined, "staff")).status).toBe(
        403,
      );
      expect((await call("GET", `/api/admin/accounting${path}`, undefined, null)).status).toBe(401);
    }
    expect((await call("GET", "/api/admin/reports", undefined, "staff")).status).toBe(403);
  });

  it("refuses bad dates and amounts", async () => {
    const good = { type: "ads", amount: 100, day: today };
    for (const bad of [
      { day: "2026-02-31" },
      { day: addDhakaCalendarDays(today, 1) },
      { amount: 0 },
      { amount: -5 },
      { type: "fun" },
    ])
      expect([
        bad,
        (await call("POST", "/api/admin/accounting/expenses", { ...good, ...bad })).status,
      ]).toEqual([bad, 400]);
    expect((await call("GET", "/api/admin/accounting?from=2026-02-02&to=2026-02-01")).status).toBe(
      400,
    );
    expect((await call("DELETE", "/api/admin/accounting/expenses/nope")).status).toBe(404);
    expect(await ExpenseModel.countDocuments()).toBe(0);
  });

  it("adds, corrects and removes one, and months add up to the year", async () => {
    const add = (body: object) => call("POST", "/api/admin/accounting/expenses", body);
    await add({ type: "ads", amount: 1000, day: "2025-01-31" });
    const { data } = await add({ type: "salary", amount: 8000, day: "2025-02-01", note: "Rakib" });
    await add({ type: "stock", amount: 50000, day: "2025-02-10" });
    await add({ type: "owner", amount: 4000, day: "2025-12-31" });
    const year = await accounts("2025-01-01", "2025-12-31");
    expect(year.expensesTotal).toBe(9000);
    expect(year.notCosts).toEqual([
      { type: "stock", total: 50000 },
      { type: "owner", total: 4000 },
    ]);
    expect(year.profit).toBe(-9000);
    expect(year.months).toHaveLength(12);
    expect(year.months.map((m: { expenses: number }) => m.expenses).slice(0, 3)).toEqual([
      1000, 8000, 0,
    ]);
    expect(year.months.reduce((sum: number, m: { profit: number }) => sum + m.profit, 0)).toBe(
      year.profit,
    );
    expect((await accounts("2025-01-01", "2025-01-31")).months).toEqual([]);

    await call("PATCH", `/api/admin/accounting/expenses/${data.item._id}`, {
      amount: 9000,
      day: "2025-01-05",
    });
    expect((await accounts("2025-01-01", "2025-01-31")).expensesTotal).toBe(10000);
    await call("DELETE", `/api/admin/accounting/expenses/${data.item._id}`);
    expect((await accounts("2025-01-01", "2025-12-31")).expensesTotal).toBe(1000);
  });

  it("writes a monthly expense once per month, and a deleted one stays gone", async () => {
    expect(dayInMonth("2026-02", 31)).toBe("2026-02-28");
    expect(monthAfter("2026-12")).toBe("2027-01");
    await MonthlyExpenseModel.create({
      type: "bills",
      amount: 5000,
      note: "Rent",
      dayOfMonth: 31,
      nextMonth: "2026-01",
    });
    await Promise.all([addDueExpenses("2026-03-30"), addDueExpenses("2026-03-30")]);
    const listed = async () =>
      (await ExpenseModel.find().sort({ day: 1 }).lean()).map((e) => e.day);
    expect(await listed()).toEqual(["2026-01-31", "2026-02-28"]);
    await ExpenseModel.deleteOne({ day: "2026-01-31" });
    await addDueExpenses("2026-03-31");
    expect(await listed()).toEqual(["2026-02-28", "2026-03-31"]);
  });

  it("starts a monthly one from the form, with the first month included", async () => {
    const res = await call("POST", "/api/admin/accounting/expenses", {
      type: "salary",
      amount: 12000,
      day: today,
      note: "Rakib",
      everyMonth: true,
    });
    expect(res.status).toBe(201);
    const { monthly, expensesTotal } = await accounts(today, today);
    expect(expensesTotal).toBe(12000);
    expect(monthly).toMatchObject([
      {
        amount: 12000,
        dayOfMonth: Number(today.slice(8)),
        nextMonth: monthAfter(today.slice(0, 7)),
      },
    ]);
    await call("PATCH", `/api/admin/accounting/monthly/${monthly[0]._id}`, { amount: 13000 });
    expect((await accounts(today, today)).expensesTotal).toBe(12000);
    await call("DELETE", `/api/admin/accounting/monthly/${monthly[0]._id}`);
    const after = await accounts(today, today);
    expect([after.monthly, after.expensesTotal]).toEqual([[], 12000]);
  });

  it("moves old monthly totals over once and asks about yearly ones", async () => {
    const old = (rangeKey: string, extra: object) =>
      AccountingOverrideModel.create({ rangeKey, from: new Date(), to: new Date(), ...extra });
    await old("2026-02-01..2026-02-28", {
      ads: 700,
      salaries: 300,
      shippingExpense: 999,
      customExpenses: [{ id: "a", label: "Photos", value: 50 }],
    });
    await old("2026-01-01..2026-12-31", { ads: 10000 });
    await old("2026-03-01..2026-03-31", {});
    const first = await accounts("2026-01-01", "2026-12-31");
    expect(first.expensesTotal).toBe(1050);
    expect(first.undecided).toMatchObject([{ from: "2026-01-01", to: "2026-12-31", total: 10000 }]);
    expect((await accounts("2026-02-01", "2026-02-28")).expenses).toEqual([
      { type: "ads", total: 700 },
      { type: "salary", total: 300 },
      { type: "other", total: 50 },
    ]);
    const id = first.undecided[0]._id;
    expect(
      (await call("POST", `/api/admin/accounting/undecided/${id}`, { add: false })).data,
    ).toEqual({ settled: true });
    const later = await accounts("2026-01-01", "2026-12-31");
    expect([later.expensesTotal, later.undecided]).toEqual([1050, []]);
  });
});

describe("profit and the money there is", () => {
  it("counts what was paid, on the day it was paid", async () => {
    const paidAt = new Date(dhakaDayStartUtc("2026-05-10").getTime() + 3600_000);
    const courier = (extra = {}) => ({
      provider: "steadfast",
      consignmentId: "1",
      status: "delivered",
      codAmount: 2500,
      ...extra,
    });
    await CourierPayoutModel.create({
      payoutId: "9",
      amount: 2380,
      cashCollected: 2500,
      charges: 120,
      paidAt,
      checkedAt: paidAt,
    });
    await order({ status: "delivered", courier: courier({ payoutId: "9", payoutAt: paidAt }) });
    // Handed over by the shop itself and marked paid.
    await order({ status: "delivered", paymentStatus: "paid", statusChangedAt: paidAt });
    // Delivered by the shop, not marked paid: no money yet.
    await order({ status: "delivered", statusChangedAt: paidAt });
    // The advance on a returned parcel stays; the goods came back.
    const returned = await order({
      status: "returned",
      paidAmount: 130,
      dueAmount: 2370,
      courier: courier({ consignmentId: "2" }),
    });
    const cancelled = await order({ status: "cancelled", paidAmount: 500 });
    await OrderModel.collection.updateMany(
      { _id: { $in: [returned._id, cancelled._id] } },
      { $set: { createdAt: paidAt } },
    );

    const may = await accounts("2026-05-01", "2026-05-31");
    expect(may.moneyIn).toEqual({
      fromSteadfast: 2380,
      paidDirectlyByCustomers: 2630,
      total: 5010,
    });
    expect(may.costOfGoods).toBe(3000);
    expect(may.profit).toBe(2010);
    expect((await accounts("2026-04-01", "2026-04-30")).profit).toBe(0);
  });

  it("follows the money since the last count", async () => {
    expect(await getMoneyNow()).toMatchObject({
      count: null,
      sinceCount: null,
      stock: { value: 15000, units: 10 },
    });
    await call("POST", "/api/admin/accounting/expenses", { type: "ads", amount: 111, day: today });
    expect(
      (await call("POST", "/api/admin/accounting/money", { accounts: [{ name: "", amount: 1 }] }))
        .status,
    ).toBe(400);
    const counted = await call("POST", "/api/admin/accounting/money", {
      accounts: [
        { name: "Bank", amount: 20000 },
        { name: "bKash", amount: 500 },
      ],
      owed: [{ name: "Supplier", amount: 3000 }],
    });
    expect(counted.data).toMatchObject({
      sinceCount: { moneyIn: 0, moneyOut: 0 },
      count: { accounts: [{ name: "Bank" }, { name: "bKash" }] },
    });
    await order({ paidAmount: 400, dueAmount: 2100 });
    await call("POST", "/api/admin/accounting/expenses", {
      type: "owner",
      amount: 250,
      day: today,
    });
    // From before the count, so it was already missing from the till.
    await call("POST", "/api/admin/accounting/expenses", {
      type: "ads",
      amount: 999,
      day: addDhakaCalendarDays(today, -1),
    });
    expect((await getMoneyNow()).sinceCount).toEqual({ moneyIn: 400, moneyOut: 250 });
  });
});
