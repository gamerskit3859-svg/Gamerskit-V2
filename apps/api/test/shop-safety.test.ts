import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { PEOPLE, tokenOf, usePeople } from "./helpers/people.js";
import { createApp } from "../src/app.js";
import { env } from "../src/env.js";
import { ensureAdmin } from "../src/lib/auth.js";
import { addDhakaCalendarDays, dhakaOrderDateKey } from "../src/lib/timezone.js";
import { CouponModel } from "../src/models/Coupon.js";
import { OrderModel } from "../src/models/Order.js";
import { ProductModel } from "../src/models/Product.js";
import { UserModel } from "../src/models/User.js";

useTestDb();
usePeople();

let server: Server;
let base: string;
let car: string;
let shirt: string;
const realFetch = globalThis.fetch;

beforeAll(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server?.close();
});
beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const category = "665f0000000000000000000a";
  const [a, b] = await ProductModel.create([
    { title: "Car", slug: "car", category, price: 2500, compareAtPrice: 2200, stock: 5 },
    {
      title: "Shirt",
      slug: "shirt",
      category,
      price: 700,
      variants: [
        {
          name: "Size",
          options: [
            { value: "M", stock: 3 },
            { value: "L", stock: 4, price: 800 },
          ],
        },
      ],
    },
  ]);
  car = String(a._id);
  shirt = String(b._id);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function call(
  method: string,
  path: string,
  body?: unknown,
  { as, headers }: { as?: "admin" | "staff" | "customer"; headers?: Record<string, string> } = {},
) {
  const res = await realFetch(`${base}/api${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(as ? { authorization: `Bearer ${tokenOf(as)}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const order = (extra: object = {}) => ({
  customer: { name: "Rahim", phone: "01711222333", address: "Mirpur", district: "Dhaka City" },
  items: [{ productId: car, title: "Car", unitPrice: 1, quantity: 1 }],
  ...extra,
});

describe("Google sign-in", () => {
  const google = (token: object | null) => {
    env.GOOGLE_CLIENT_ID = "our-shop";
    vi.stubGlobal("fetch", async (url: string | URL) => {
      if (!token) return Response.json({ error: "invalid_token" }, { status: 400 });
      return String(url).includes("tokeninfo")
        ? Response.json({ aud: "our-shop", sub: "g-1", email_verified: "true", ...token })
        : Response.json({ name: "Someone", picture: "https://example.com/a.png" });
    });
  };
  const signIn = (body: object) => call("POST", "/auth/oauth/google", body);

  it("does not take the browser's word for who someone is", async () => {
    google(null);
    const { email } = PEOPLE.admin;
    expect((await signIn({ email, name: "x", providerId: "x" })).status).toBe(400);
    expect(
      (await signIn({ email, name: "x", providerId: "x", accessToken: "made-up" })).status,
    ).toBe(401);
    expect(
      (await call("POST", "/auth/oauth/facebook", { email, name: "x", providerId: "x" })).status,
    ).toBe(404);
  });

  it("refuses a token made for another site or an unconfirmed email", async () => {
    google({ email: PEOPLE.admin.email, aud: "another-site" });
    expect((await signIn({ accessToken: "t" })).status).toBe(401);
    google({ email: PEOPLE.admin.email, email_verified: "false" });
    expect((await signIn({ accessToken: "t" })).status).toBe(401);
  });

  it("signs in whoever Google says it is", async () => {
    google({ email: "new@example.com" });
    const { status, body } = await signIn({ accessToken: "t", email: PEOPLE.admin.email });
    expect(status).toBe(200);
    expect(body.user).toMatchObject({
      email: "new@example.com",
      role: "customer",
      name: "Someone",
    });
  });

  it("says so when it is not set up", async () => {
    google({ email: "new@example.com" });
    env.GOOGLE_CLIENT_ID = "";
    expect((await signIn({ accessToken: "t" })).status).toBe(503);
  });
});

describe("who gets into the dashboard", () => {
  it("shuts someone out as soon as they are taken off the staff", async () => {
    expect((await call("GET", "/orders", undefined, { as: "staff" })).status).toBe(200);
    await UserModel.updateOne({ _id: PEOPLE.staff.sub }, { role: "customer" });
    expect((await call("GET", "/orders", undefined, { as: "staff" })).status).toBe(403);
    expect(
      (await call("POST", "/orders", order({ source: "manual" }), { as: "staff" })).status,
    ).toBe(403);
    await UserModel.deleteOne({ _id: PEOPLE.staff.sub });
    expect((await call("GET", "/orders", undefined, { as: "staff" })).status).toBe(403);
  });

  it("does not let the owner lock themselves out", async () => {
    const own = `/admin/users/${PEOPLE.admin.sub}`;
    expect((await call("PATCH", own, { role: "customer" }, { as: "admin" })).status).toBe(400);
    expect((await call("DELETE", own, undefined, { as: "admin" })).status).toBe(400);
  });

  it("never opens a live shop with the password from the example", async () => {
    await UserModel.deleteMany({});
    const { NODE_ENV } = env;
    env.NODE_ENV = "production";
    await ensureAdmin();
    env.NODE_ENV = NODE_ENV;
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it("limits sign-in attempts but not looking at pages", async () => {
    const limitLeft = async (method: string, path: string) =>
      (await realFetch(`${base}/api/auth${path}`, { method })).headers.get("ratelimit-limit");
    expect(await limitLeft("POST", "/login")).toBe("60");
    expect(await limitLeft("GET", "/me")).toBe("1000");
  });

  it("survives a cookie it cannot read", async () => {
    const { status } = await call("GET", "/products", undefined, {
      headers: { cookie: "x=%; y=100%" },
    });
    expect(status).toBe(200);
    expect((await call("GET", "/auth/me", undefined, { headers: { cookie: "x=%" } })).status).toBe(
      401,
    );
  });
});

describe("an order from the shop", () => {
  it("is charged at the shop's price", async () => {
    const { status, body } = await call("POST", "/orders", order());
    expect(status).toBe(201);
    expect(body.order).toMatchObject({ subtotal: 2200, total: 2270 });
  });

  it.each([
    ["a made-up line", { items: [{ title: "Car", unitPrice: 1, quantity: 1, custom: true }] }],
    ["a line with no product", { items: [{ title: "Car", unitPrice: 1, quantity: 1 }] }],
    [
      "a product that is gone",
      {
        items: [{ productId: "665f0000000000000000000b", title: "Car", unitPrice: 1, quantity: 1 }],
      },
    ],
    ["a payment only staff can record", { paymentMethod: "manual", advance: 2000 }],
  ])("refuses %s", async (_name, extra) => {
    const { status, body } = await call("POST", "/orders", order(extra));
    expect(status).toBe(400);
    expect(typeof body.error).toBe("string");
    expect(await OrderModel.countDocuments()).toBe(0);
  });

  it("refuses a product that was hidden", async () => {
    await ProductModel.updateOne({ _id: car }, { isActive: false });
    expect((await call("POST", "/orders", order())).body.error).toContain("no longer available");
  });

  it("ignores an advance nobody received", async () => {
    const { body } = await call("POST", "/orders", order({ advance: 2270, paidAmount: 2270 }));
    expect(body.order).toMatchObject({ paidAmount: 0, dueAmount: 2270, paymentStatus: "unpaid" });
  });
});

describe("an order staff type in", () => {
  it("keeps the price and the advance they typed", async () => {
    const { status, body } = await call(
      "POST",
      "/orders",
      order({
        source: "manual",
        advance: 500,
        items: [
          { productId: car, title: "Car", unitPrice: 2000, quantity: 1 },
          {
            productId: shirt,
            title: "Shirt",
            unitPrice: 650,
            quantity: 2,
            selectedVariants: { Size: "L" },
          },
          { title: "Gift wrap", unitPrice: 50, quantity: 1, custom: true },
        ],
      }),
      { as: "staff" },
    );
    expect(status).toBe(201);
    expect(body.order).toMatchObject({ subtotal: 3350, paidAmount: 500, paymentStatus: "partial" });
    const left = await ProductModel.findById(shirt).lean();
    expect(left.variants[0].options.map((option: { stock: number }) => option.stock)).toEqual([
      3, 2,
    ]);
  });

  it("is not sent to the courier once it is cancelled", async () => {
    const { body } = await call("POST", "/orders", order({ source: "manual" }), { as: "staff" });
    await OrderModel.updateOne({ _id: body.order._id }, { status: "cancelled" });
    const sent = await call(
      "POST",
      `/admin/steadfast/orders/${body.order._id}/create`,
      {},
      { as: "staff" },
    );
    expect(sent.status).toBe(409);
    expect(sent.body.error).toContain("cancelled");
  });
});

describe("searching", () => {
  it("takes what was typed literally", async () => {
    await call("POST", "/orders", order());
    await OrderModel.updateOne({}, { "customer.phone": "+8801711222333" });
    for (const path of ["/orders?q=", "/admin/customers?q="]) {
      expect(
        (await call("GET", `${path}${encodeURIComponent("+88017")}`, undefined, { as: "staff" }))
          .body.total,
      ).toBe(1);
      expect(
        (await call("GET", `${path}${encodeURIComponent("(")}`, undefined, { as: "staff" })).body
          .total,
      ).toBe(0);
    }
    expect(
      (await call("GET", `/admin/users?q=${encodeURIComponent("*")}`, undefined, { as: "admin" }))
        .status,
    ).toBe(200);
  });

  it("answers 404 for an id that is none", async () => {
    expect((await call("GET", "/orders/nonsense", undefined, { as: "staff" })).status).toBe(404);
  });
});

describe("customers", () => {
  it("do not count what was cancelled as spent", async () => {
    await call("POST", "/orders", order());
    const { body } = await call(
      "POST",
      "/orders",
      order({ customer: { ...order().customer, name: "Rahim Uddin" } }),
    );
    await OrderModel.updateOne({ _id: body.order._id }, { status: "cancelled" });
    const { body: list } = await call("GET", "/admin/customers", undefined, { as: "staff" });
    expect(list.items).toMatchObject([{ name: "Rahim Uddin", orders: 2, revenue: 2270 }]);
  });
});

describe("coupons", () => {
  const save = (body: object, id?: string) =>
    call(id ? "PATCH" : "POST", `/admin/coupons${id ? `/${id}` : ""}`, body, { as: "admin" });
  const check = (code = "EID") => call("POST", "/coupons/validate", { code, subtotal: 2200 });

  it("count until the end of their last day in Bangladesh", async () => {
    const today = dhakaOrderDateKey();
    const made = await save({
      code: "eid",
      type: "percent",
      value: 10,
      startsAt: today,
      endsAt: today,
    });
    expect(made.status).toBe(201);
    expect((await check()).body.coupon).toMatchObject({ code: "EID", discount: 220 });
    const placed = await call("POST", "/orders", order({ couponCode: "eid" }));
    expect(placed.body.order).toMatchObject({ discount: 220, total: 2050 });

    await save({ endsAt: addDhakaCalendarDays(today, -1) }, made.body.item._id);
    expect((await check()).body.error).toContain("expired");
    expect((await call("POST", "/orders", order({ couponCode: "eid" }))).status).toBe(400);
  });

  it("can have a date or limit taken off again", async () => {
    const day = addDhakaCalendarDays(dhakaOrderDateKey(), -3);
    const { body } = await save({
      code: "EID",
      type: "fixed",
      value: 100,
      endsAt: day,
      minOrder: 5000,
    });
    expect((await save({ endsAt: null, minOrder: 0 }, body.item._id)).status).toBe(200);
    expect((await check()).status).toBe(200);
  });

  it("explain what is wrong", async () => {
    await save({ code: "EID", type: "fixed", value: 100 });
    expect((await save({ code: "eid", type: "fixed", value: 5 })).status).toBe(409);
    expect((await save({ code: "BIG", type: "percent", value: 150 })).body.error).toContain("100");
    expect(await CouponModel.countDocuments()).toBe(1);
    expect((await check("NOPE")).status).toBe(404);
  });
});
