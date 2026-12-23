import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { createApp } from "../src/app.js";
import { signToken } from "../src/lib/auth.js";
import { maskName } from "../src/lib/public-order.js";
import { OrderModel } from "../src/models/Order.js";
import { UserModel } from "../src/models/User.js";

useTestDb();

let server: Server;
let base: string;

beforeAll(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => {
  server?.close();
});

const NUMBER = "GK-20261223-ABCDE";
const PHONE = "01711222333";
/** Everything about the customer that must stay on the server. */
const PRIVATE = [
  PHONE,
  "Rahim Uddin",
  "rahim@example.com",
  "House 7",
  "Mirpur",
  "01999888777",
  "call after five",
  "gift for Karim",
  "bkash",
];

beforeEach(async () => {
  await OrderModel.create({
    orderNumber: NUMBER,
    customer: {
      name: "Rahim Uddin",
      phone: PHONE,
      email: "rahim@example.com",
      address: "House 7, Road 3",
      district: "Dhaka City",
      thana: "Mirpur",
    },
    items: [
      {
        title: "RC Car",
        unitPrice: 1500,
        quantity: 2,
        selectedVariants: { Battery: "Double" },
        note: "gift for Karim",
      },
    ],
    subtotal: 3000,
    shippingFee: 70,
    total: 3070,
    paidAmount: 1000,
    dueAmount: 2070,
    paymentMethod: "bkash",
    senderNumber: "01999888777",
    notes: "call after five",
    courier: {
      trackingCode: "TRACK123",
      updatedAt: new Date(),
      response: {
        consignment: { recipient_address: "House 7", recipient_phone: PHONE, status: "in_review" },
      },
    },
  });
});

function expectPublic(body: string) {
  for (const secret of PRIVATE) expect(body).not.toContain(secret);
  expect(body).toContain("Ra***");
}

describe("public order lookups hide the customer's details", () => {
  it.each([PHONE, `+88${PHONE}`, NUMBER, "TRACK123"])("tracking by %s", async (q) => {
    const res = await fetch(`${base}/orders/track?q=${encodeURIComponent(q)}`);
    expect(res.status).toBe(200);
    const body = await res.text();
    expectPublic(body);
    const [order] = JSON.parse(body).orders;
    expect(order).toMatchObject({
      orderNumber: NUMBER,
      customer: { name: "Ra***", district: "Dhaka City" },
      items: [{ title: "RC Car", quantity: 2, selectedVariants: { Battery: "Double" } }],
      total: 3070,
      dueAmount: 2070,
      status: "confirmed",
      courier: { trackingCode: "TRACK123", status: "in_review" },
    });
  });

  it("the order page", async () => {
    const res = await fetch(`${base}/orders/by-number/${NUMBER}`);
    expect(res.status).toBe(200);
    expectPublic(await res.text());
  });

  it("the courier refresh", async () => {
    const res = await fetch(`${base}/orders/track/courier-refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: PHONE, orderNumber: NUMBER }),
    });
    expect(res.status).toBe(200);
    expectPublic(await res.text());
  });

  it("an account that merely claims the customer's phone number", async () => {
    const user = await UserModel.create({ email: "other@example.com", phone: PHONE });
    const token = signToken({ sub: String(user._id), email: user.email, role: user.role });
    const res = await fetch(`${base}/auth/orders`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    expectPublic(await res.text());
  });

  it("has no separate phone lookup, and staff still see the full order", async () => {
    expect((await fetch(`${base}/orders/by-phone/${PHONE}`)).status).toBe(404);

    const { _id } = (await OrderModel.findOne({ orderNumber: NUMBER }))!;
    expect((await fetch(`${base}/orders/${_id}`)).status).toBe(401);
    const admin = await UserModel.create({ email: "admin@example.com", role: "admin" });
    const token = signToken({ sub: String(admin._id), email: admin.email, role: "admin" });
    const res = await fetch(`${base}/orders/${_id}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const body = await res.text();
    expect(body).toContain("Rahim Uddin");
    expect(body).toContain(PHONE);
  });
});

describe("maskName", () => {
  it("never shows a whole name", () => {
    expect(maskName("Nasif Uddin")).toBe("Na***");
    expect(maskName("Ali")).toBe("A***");
    expect(maskName("J")).toBe("J***");
    expect(maskName("")).toBe("***");
    expect(maskName(undefined)).toBe("***");
  });
});
