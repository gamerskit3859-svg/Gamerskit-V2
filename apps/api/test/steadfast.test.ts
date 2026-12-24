import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { createApp } from "../src/app.js";
import { env } from "../src/env.js";
import { signToken } from "../src/lib/auth.js";
import { steadfastWebhookToken } from "../src/lib/steadfast-token.js";
import { OrderModel } from "../src/models/Order.js";
import { UserModel } from "../src/models/User.js";
import { describeItems, normalizeBdPhone } from "../src/services/steadfast.service.js";

useTestDb();

/** A stand-in for Steadfast: what it was asked, and what it should answer. */
type Reply = { status?: number; body: unknown; delay?: number };
let calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
let replies: Record<string, Reply> = {};

let shop: Server;
let steadfast: Server;
let base: string;
let admin: string;
let staff: string;

beforeAll(() => {
  const fake = express();
  fake.use(express.json());
  fake.use(async (req, res) => {
    calls.push({ method: req.method, path: req.path, body: req.body });
    const reply = replies[`${req.method} ${req.path}`] ?? { status: 404, body: { status: 404 } };
    if (reply.delay) await new Promise((done) => setTimeout(done, reply.delay));
    res.status(reply.status ?? 200).json(reply.body);
  });
  steadfast = fake.listen(0);
  env.STEADFAST_BASE_URL = `http://127.0.0.1:${(steadfast.address() as AddressInfo).port}`;
  env.STEADFAST_API_KEY = "test-key";
  env.STEADFAST_SECRET_KEY = "test-secret";
  shop = createApp().listen(0);
  base = `http://127.0.0.1:${(shop.address() as AddressInfo).port}/api`;
});
afterAll(() => {
  shop?.close();
  steadfast?.close();
});

beforeEach(async () => {
  calls = [];
  replies = {};
  const [a, s] = await UserModel.create([
    { name: "Admin", email: "admin@example.com", role: "admin" },
    { name: "Staff", email: "staff@example.com", role: "staff" },
  ]);
  admin = signToken({ sub: String(a._id), role: "admin", email: a.email });
  staff = signToken({ sub: String(s._id), role: "staff", email: s.email });
});

async function call(method: string, path: string, body?: unknown, token = admin) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const push = (body: unknown, token = steadfastWebhookToken()) =>
  call("POST", "/webhooks/steadfast", body, token);

const PHONE = "+880 1711-222333";
let serial = 0;
function makeOrder(extra: Record<string, unknown> = {}) {
  serial += 1;
  return OrderModel.create({
    orderNumber: `GK-TEST-${serial}`,
    customer: { name: "Rahim", phone: PHONE, address: "House 7", district: "Dhaka" },
    items: [
      {
        title: "France Jersey",
        unitPrice: 1000,
        quantity: 2,
        selectedVariants: { "Size:": "M= Chest 38, Length 27" },
      },
    ],
    subtotal: 2000,
    total: 2070,
    dueAmount: 2070,
    status: "called_confirmed",
    ...extra,
  });
}
const sent = (consignmentId: string, extra: Record<string, unknown> = {}) => ({
  courier: { provider: "steadfast", consignmentId, codAmount: 2070, status: "pending", ...extra },
});
const created = {
  status: 200,
  consignment: { consignment_id: 77, tracking_code: "TRK77", status: "in_review" },
};
const creates = () => calls.filter((c) => c.path === "/create_order");
const read = (id: unknown) => OrderModel.findById(id).lean();

describe("sending", () => {
  it("describes the parcel with quantity and size, and cleans the phone", async () => {
    replies["POST /create_order"] = { body: created };
    const order = await makeOrder();
    const res = await call("POST", `/admin/steadfast/orders/${order._id}/create`);
    expect(res.status).toBe(201);
    expect(creates()[0].body).toMatchObject({
      recipient_phone: "01711222333",
      item_description: "2 x France Jersey (Size: M)",
      cod_amount: 2070,
    });
    const saved = await read(order._id);
    expect(saved?.courier).toMatchObject({
      consignmentId: "77",
      trackingCode: "TRK77",
      codAmount: 2070,
      status: "in_review",
    });
    expect(saved?.courierSendingAt).toBeUndefined();
  });

  it("creates one parcel when two people send at once", async () => {
    replies["POST /create_order"] = { body: created, delay: 150 };
    const order = await makeOrder();
    const path = `/admin/steadfast/orders/${order._id}/create`;
    const results = await Promise.all([call("POST", path), call("POST", path), call("POST", path)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect((await call("POST", path)).status).toBe(409);
    expect(creates()).toHaveLength(1);
  });

  it("does not mark an order sent without a parcel number", async () => {
    replies["POST /create_order"] = { body: { status: 200, message: "ok" } };
    const order = await makeOrder();
    const path = `/admin/steadfast/orders/${order._id}/create`;
    expect((await call("POST", path)).status).toBe(502);
    expect((await read(order._id))?.courier).toBeUndefined();
    replies["POST /create_order"] = { body: created };
    expect((await call("POST", path)).status).toBe(201);
  });

  it("recognises a parcel whose confirmation was lost", async () => {
    const order = await makeOrder();
    replies["POST /create_order"] = {
      status: 422,
      body: { errors: { invoice: ["Already taken."] } },
    };
    replies[`GET /status_by_invoice/${order.orderNumber}`] = {
      body: { status: 200, delivery_status: "in_review" },
    };
    const res = await call("POST", `/admin/steadfast/orders/${order._id}/create`);
    expect(res.status).toBe(201);
    expect(res.body.order.courier).toMatchObject({
      invoice: order.orderNumber,
      status: "in_review",
    });
  });

  it("passes on Steadfast's reason, and never as a sign-out", async () => {
    const order = await makeOrder();
    const path = `/admin/steadfast/orders/${order._id}/create`;
    replies["POST /create_order"] = {
      body: { status: 400, errors: { recipient_phone: ["Must be 11 digits."] } },
    };
    expect(await call("POST", path)).toMatchObject({
      status: 400,
      body: { error: "Must be 11 digits." },
    });
    replies["POST /create_order"] = { status: 401, body: { message: "Unauthorized" } };
    expect((await call("POST", path)).status).toBe(502);
  });

  it("reads phones and items in every shape", () => {
    expect(
      ["01711222333", "8801711222333", "1711222333", "008801711222333", ""].map(normalizeBdPhone),
    ).toEqual(["01711222333", "01711222333", "01711222333", "01711222333", ""]);
    expect(
      describeItems([
        { title: "RC Car", quantity: 1 },
        { title: "Tee", quantity: 3, selectedVariants: new Map([["Color", "Red"]]) },
      ]),
    ).toBe("1 x RC Car; 3 x Tee (Color: Red)");
    expect(describeItems(undefined)).toBe("");
  });
});

describe("automatic updates", () => {
  const delivered = {
    notification_type: "delivery_status",
    consignment_id: 501,
    invoice: "x",
    cod_amount: 2070,
    status: "Delivered",
    delivery_charge: 110,
    tracking_message: "Parcel delivered",
    updated_at: "2026-12-20 18:05:00",
  };

  it("refuses a caller without the secret", async () => {
    const order = await makeOrder(sent("501"));
    expect((await push(delivered, "wrong")).status).toBe(401);
    expect((await push(delivered, env.STEADFAST_API_KEY)).status).toBe(401);
    expect((await read(order._id))?.status).toBe("called_confirmed");
  });

  it("closes a delivered order once, however often it is told", async () => {
    const order = await makeOrder(sent("501"));
    const results = await Promise.all([push(delivered), push(delivered), push(delivered)]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    const saved = await read(order._id);
    expect(saved?.status).toBe("delivered");
    expect(saved?.statusHistory).toHaveLength(1);
    expect(saved?.courier.events).toHaveLength(1);
    expect(saved?.courier).toMatchObject({
      status: "delivered",
      deliveryCharge: 110,
      collectedAmount: 2070,
    });
    // 18:05 in Bangladesh is 12:05 UTC.
    expect(saved?.courier.events[0].at.toISOString()).toBe("2026-12-20T12:05:00.000Z");
  });

  it("leaves an order alone that someone already settled", async () => {
    const order = await makeOrder({ ...sent("501"), status: "returned" });
    await push(delivered);
    expect((await read(order._id))?.status).toBe("returned");
    replies["GET /status_by_cid/501"] = { body: { status: 200, delivery_status: "delivered" } };
    await call("POST", `/admin/steadfast/orders/${order._id}/sync`);
    expect((await read(order._id))?.status).toBe("returned");
  });

  it("ignores a status that arrives late", async () => {
    const order = await makeOrder(sent("501"));
    await push({ ...delivered, status: "cancelled" });
    await push({
      ...delivered,
      status: "pending",
      updated_at: "2026-12-19 10:00:00",
      tracking_message: "At hub",
    });
    await push({
      ...delivered,
      status: "pending",
      updated_at: "2026-12-21 10:00:00",
      tracking_message: "At hub again",
    });
    const saved = await read(order._id);
    expect(saved?.courier.status).toBe("cancelled");
    expect(saved?.courier.events.map((e: { message: string }) => e.message)).toEqual([
      "At hub",
      "Parcel delivered",
      "At hub again",
    ]);
  });

  it("adds a tracking line without touching the status", async () => {
    const order = await makeOrder(sent("501"));
    await push({
      notification_type: "tracking_update",
      consignment_id: 501,
      tracking_message: "Arrived at Mirpur",
      updated_at: "2026-12-20 09:00:00",
    });
    const saved = await read(order._id);
    expect(saved?.courier.status).toBe("pending");
    expect(saved?.courier.events[0].message).toBe("Arrived at Mirpur");
  });

  it("finds an order by number, but never swaps its parcel", async () => {
    const unsent = await makeOrder();
    await push({
      ...delivered,
      consignment_id: 900,
      invoice: unsent.orderNumber,
      status: "pending",
    });
    expect((await read(unsent._id))?.courier).toMatchObject({
      consignmentId: "900",
      provider: "steadfast",
    });
    const other = await makeOrder(sent("501"));
    const res = await push({ ...delivered, consignment_id: 999, invoice: other.orderNumber });
    expect(res.body.message).toMatch(/No order/);
    expect((await read(other._id))?.courier.consignmentId).toBe("501");
  });

  it("survives junk", async () => {
    for (const body of [
      {},
      [],
      { consignment_id: { $ne: null }, invoice: { $ne: null } },
      { consignment_id: 501, status: 5, updated_at: 7 },
    ]) {
      expect((await push(body)).status).toBe(200);
    }
  });

  it("lists brought-back parcels until someone settles them", async () => {
    const order = await makeOrder(sent("501"));
    await makeOrder();
    await push({ ...delivered, status: "cancelled" });
    const list = await call("GET", "/orders?courierProblem=1");
    expect(list.body).toMatchObject({ total: 1, courierProblems: 1 });
    expect(list.body.items[0].orderNumber).toBe(order.orderNumber);
    expect((await call("GET", "/orders")).body).toMatchObject({ total: 2, courierProblems: 1 });
    await call("PATCH", `/orders/${order._id}`, { status: "returned" });
    expect((await call("GET", "/orders?courierProblem=1")).body).toMatchObject({
      total: 0,
      courierProblems: 0,
    });
  });

  it("keeps parcel messages away from customers", async () => {
    const order = await makeOrder(sent("501"));
    await push({ ...delivered, tracking_message: "Rider Karim 01999888777" });
    const res = await call("GET", `/orders/track?q=${order.orderNumber}`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain(order.orderNumber);
    expect(JSON.stringify(res.body)).not.toContain("01999888777");
  });

  it("shows the secret to admins only, with the last message time", async () => {
    expect((await call("GET", "/admin/steadfast/webhook", undefined, staff)).status).toBe(403);
    expect((await call("GET", "/admin/steadfast/webhook")).body).toEqual({
      token: steadfastWebhookToken(),
      lastMessageAt: null,
    });
    await push(delivered);
    expect((await call("GET", "/admin/steadfast/webhook")).body.lastMessageAt).toBeTruthy();
    expect(JSON.stringify((await call("GET", "/settings")).body)).not.toContain("steadfast");
  });
});

describe("customer check", () => {
  const SCORE = "GET /fraud_check/score/01711222333";

  it("counts the customer's earlier orders and saves the score", async () => {
    await makeOrder({
      status: "delivered",
      customer: { name: "R", phone: "01711222333", address: "a" },
    });
    await makeOrder({ status: "returned" });
    await makeOrder({ customer: { name: "Other", phone: "01800000000", address: "a" } });
    const order = await makeOrder();
    const path = `/admin/steadfast/orders/${order._id}/customer-check`;
    expect((await call("GET", path)).body).toEqual({
      history: { orders: 2, delivered: 1, failed: 1 },
      score: null,
    });
    expect(calls).toHaveLength(0);
    replies[SCORE] = {
      body: {
        status: 200,
        delivery_ratio: "83.3%",
        volume_range: "10-50",
        cancellation_ratio: 16.7,
        total_reports: 1,
        level: "Medium",
      },
    };
    const res = await call("POST", path, undefined, staff);
    expect(res.body.score).toMatchObject({
      deliveryRatio: 83,
      parcels: "10-50",
      cancelled: "16.7%",
      reports: 1,
      level: "Medium",
    });
    expect((await call("GET", path)).body.score.deliveryRatio).toBe(83);
  });

  it("reads the older reply, a new customer, and refuses to guess", async () => {
    const order = await makeOrder();
    const path = `/admin/steadfast/orders/${order._id}/customer-check`;
    replies[SCORE] = { body: { total_parcels: 8, total_delivered: 6, total_cancelled: 2 } };
    expect((await call("POST", path)).body.score).toMatchObject({
      deliveryRatio: 75,
      delivered: "6",
      cancelled: "2",
    });
    replies[SCORE] = { body: { total_parcels: 0, total_delivered: 0, total_cancelled: 0 } };
    const fresh = (await call("POST", path)).body.score;
    expect(fresh.parcels).toBe("0");
    expect(fresh.deliveryRatio).toBeUndefined();
    replies[SCORE] = { body: { message: "hello" } };
    expect((await call("POST", path)).status).toBe(502);
  });

  it("does not ask about an incomplete number", async () => {
    const order = await makeOrder({ customer: { name: "R", phone: "12345", address: "a" } });
    expect((await call("POST", `/admin/steadfast/orders/${order._id}/customer-check`)).status).toBe(
      422,
    );
    expect(calls).toHaveLength(0);
  });
});

describe("return requests", () => {
  it("asks once, follows the status, and allows a new one after a cancellation", async () => {
    const order = await makeOrder(sent("501"));
    const path = `/admin/steadfast/orders/${order._id}/return`;
    replies["POST /create_return_request"] = {
      body: { id: 9, status: "pending", reason: "Wrong size" },
      delay: 100,
    };
    const both = await Promise.all([
      call("POST", path, { reason: "Wrong size" }),
      call("POST", path, {}),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.consignment_id).toBe("501");
    replies["GET /get_return_request/9"] = { body: { id: 9, status: "cancelled" } };
    expect((await call("POST", `${path}/refresh`)).body.order.courier.returnRequest.status).toBe(
      "cancelled",
    );
    expect((await call("POST", path, {})).status).toBe(201);
    expect((await read(order._id))?.status).toBe("called_confirmed");
  });

  it("can be tried again after Steadfast refuses, and needs a sent parcel", async () => {
    const order = await makeOrder(sent("501"));
    const path = `/admin/steadfast/orders/${order._id}/return`;
    replies["POST /create_return_request"] = {
      status: 422,
      body: { message: "Not possible yet." },
    };
    expect(await call("POST", path, {})).toMatchObject({
      status: 422,
      body: { error: "Not possible yet." },
    });
    expect((await read(order._id))?.courier.returnRequest).toBeUndefined();
    const unsent = await makeOrder();
    expect((await call("POST", `/admin/steadfast/orders/${unsent._id}/return`, {})).status).toBe(
      400,
    );
  });
});

describe("payouts", () => {
  it("matches parcels to orders and spots missing money", async () => {
    const paid = await makeOrder({ ...sent("1", { status: "delivered" }), status: "delivered" });
    const short = await makeOrder({ ...sent("2", { status: "delivered" }), status: "delivered" });
    const cancelled = await makeOrder(sent("3", { status: "cancelled" }));
    const missing = await makeOrder({ ...sent("4", { status: "delivered" }), status: "delivered" });
    await makeOrder({ ...sent("5", { status: "delivered", codAmount: 0 }), status: "delivered" });
    replies["GET /payments"] = {
      body: { data: [{ id: 31, amount: "3,500", status: "paid", created_at: "2026-12-20" }] },
    };
    replies["GET /payments/31"] = {
      body: {
        id: 31,
        amount: 3500,
        created_at: "not a date",
        consignments: [
          {
            id: 91,
            consignment_id: 1,
            cod_amount: 2070,
            delivery_charge: 110,
            status: "delivered",
          },
          {
            id: 92,
            consignment_id: 2,
            cod_amount: "1500",
            delivery_charge: 110,
            status: "delivered",
          },
          { id: 93, consignment_id: 3, cod_amount: 0, delivery_charge: 60, status: "cancelled" },
          { id: 94, consignment_id: 88, invoice: "HAND-1", cod_amount: 400, status: "delivered" },
        ],
      },
    };
    const before = await call("GET", "/admin/steadfast/payouts");
    expect(before.body.items).toEqual([
      { id: "31", amount: 3500, status: "paid", paidAt: "2026-12-20", checked: false },
    ]);
    expect((await call("GET", "/admin/steadfast/payouts/unpaid")).body.items).toHaveLength(3);

    expect((await call("POST", "/admin/steadfast/payouts/check-new")).body).toEqual({
      checked: 1,
      remaining: 0,
    });
    expect((await call("POST", "/admin/steadfast/payouts/check-new")).body).toEqual({
      checked: 0,
      remaining: 0,
    });
    expect((await call("GET", "/admin/steadfast/payouts")).body.items[0]).toMatchObject({
      checked: true,
      parcels: 4,
      problems: 2,
    });

    const unpaid = (await call("GET", "/admin/steadfast/payouts/unpaid")).body;
    expect(unpaid.items.map((o: { orderNumber: string }) => o.orderNumber)).toEqual([
      missing.orderNumber,
    ]);
    expect(unpaid.total).toBe(2070);

    const detail = (await call("POST", "/admin/steadfast/payouts/31/check", { status: "paid" }))
      .body;
    expect(detail.parcels.map((p: { problem?: string }) => p.problem)).toEqual([
      undefined,
      "short",
      undefined,
      "no_order",
    ]);
    expect(detail.parcels[1]).toMatchObject({
      orderNumber: short.orderNumber,
      asked: 2070,
      cod: 1500,
    });
    expect((await read(paid._id))?.courier).toMatchObject({
      payoutId: "31",
      payoutAmount: 2070,
      deliveryCharge: 110,
    });
    expect((await read(cancelled._id))?.courier.payoutId).toBe("31");

    replies["GET /payments"] = { body: [{ id: 31, amount: 3500, status: "revised" }] };
    expect((await call("GET", "/admin/steadfast/payouts")).body.items[0].checked).toBe(false);
  });

  it("follows pages and stays closed to staff", async () => {
    replies["GET /payments"] = {
      body: { data: { data: [{ id: 1, amount: 5 }], current_page: 1, last_page: 3 } },
    };
    expect((await call("GET", "/admin/steadfast/payouts")).body).toMatchObject({
      hasMore: true,
      items: [{ id: "1" }],
    });
    replies["GET /payments"] = {
      body: { data: [{ id: 1, amount: 5 }], current_page: 1, last_page: 2 },
    };
    expect((await call("GET", "/admin/steadfast/payouts")).body.hasMore).toBe(true);
    replies["GET /payments"] = {
      body: { data: [{ id: 1, amount: 5 }], current_page: 2, last_page: 2 },
    };
    expect((await call("GET", "/admin/steadfast/payouts")).body.hasMore).toBe(false);
    for (const [method, path] of [
      ["GET", "payouts"],
      ["GET", "payouts/unpaid"],
      ["POST", "payouts/check-new"],
      ["POST", "payouts/1/check"],
    ]) {
      expect((await call(method, `/admin/steadfast/${path}`, undefined, staff)).status).toBe(403);
    }
  });
});
