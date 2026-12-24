import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { useTestDb } from "./helpers/db.js";
import { createApp } from "../src/app.js";
import { env } from "../src/env.js";
import { signToken } from "../src/lib/auth.js";
import { isAllowedRedirect } from "../src/connector/oauth.js";
import { CONNECTOR_TOOLS } from "../src/connector/server.js";
import { CategoryModel } from "../src/models/Category.js";
import { ConnectorActionModel, ConnectorGrantModel } from "../src/models/Connector.js";
import { OrderModel } from "../src/models/Order.js";
import { ProductModel } from "../src/models/Product.js";
import { UserModel } from "../src/models/User.js";

useTestDb();

const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
let shop: Server;
let steadfast: Server;
let origin: string;
let replies: Record<string, unknown> = {};
let sent = 0;
let visitor = 0;
let adminId: string;
let admin: string;
let staff: string;
let rc: string;

beforeAll(() => {
  const fake = express();
  fake.use((req, res) => {
    if (req.path === "/create_order") sent += 1;
    const reply = replies[`${req.method} ${req.path}`];
    res.status(reply ? 200 : 404).json(reply ?? { status: 404 });
  });
  steadfast = fake.listen(0);
  env.STEADFAST_BASE_URL = `http://127.0.0.1:${(steadfast.address() as AddressInfo).port}`;
  env.STEADFAST_API_KEY = "test-key";
  env.STEADFAST_SECRET_KEY = "test-secret";
  shop = createApp().listen(0);
  origin = `http://localhost:${(shop.address() as AddressInfo).port}`;
  env.CONNECTOR_API_URL = origin;
  env.CONNECTOR_SITE_URL = "https://shop.test";
});
afterAll(() => {
  shop?.close();
  steadfast?.close();
});

beforeEach(async () => {
  replies = {};
  sent = 0;
  const [a, s] = await UserModel.create([
    { name: "Admin", email: "admin@example.com", role: "admin" },
    { name: "Staff", email: "staff@example.com", role: "staff" },
  ]);
  adminId = String(a._id);
  admin = signToken({ sub: adminId, role: "admin", email: a.email });
  staff = signToken({ sub: String(s._id), role: "staff", email: s.email });
  rc = String((await CategoryModel.create({ name: "RC Car", slug: "rc-car" }))._id);
});

const post = (path: string, body: unknown, token?: string) =>
  fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
const form = (path: string, body: Record<string, string>) =>
  fetch(`${origin}${path}`, { method: "POST", body: new URLSearchParams(body) });

const register = (redirect = CALLBACK) =>
  post("/api/connector/register", {
    client_name: "Claude",
    redirect_uris: [redirect],
    token_endpoint_auth_method: "none",
  });

/** Everything up to the "Allow Claude?" page. */
async function begin() {
  const { client_id } = (await (await register()).json()) as { client_id: string };
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    client_id,
    redirect_uri: CALLBACK,
    response_type: "code",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "abc",
    resource: `${origin}/api/connector/mcp`,
  });
  const res = await fetch(`${origin}/api/connector/authorize?${query}`, { redirect: "manual" });
  const page = new URL(res.headers.get("location")!);
  return { client_id, verifier, page, request: page.searchParams.get("request")! };
}
const allow = (request: string, access = "full", token = admin) =>
  post(`/api/admin/connector/requests/${request}/allow`, { access }, token);

async function tokens() {
  const { client_id, verifier, request } = await begin();
  const { redirectTo } = (await (await allow(request)).json()) as { redirectTo: string };
  const exchange = () =>
    form("/api/connector/token", {
      grant_type: "authorization_code",
      client_id,
      code: new URL(redirectTo).searchParams.get("code")!,
      code_verifier: verifier,
      redirect_uri: CALLBACK,
    });
  const refresh = (refresh_token: string) =>
    form("/api/connector/token", { grant_type: "refresh_token", client_id, refresh_token });
  return {
    redirectTo,
    exchange,
    refresh,
    first: (await (await exchange()).json()) as Record<string, string>,
  };
}

/** The official client doing what Claude does: find the sign-in, register, connect. */
async function connect(access: "full" | "view" = "full") {
  const saved: Record<string, unknown> = {};
  let code = "";
  const provider: OAuthClientProvider = {
    redirectUrl: CALLBACK,
    clientMetadata: {
      client_name: "Claude",
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: "none",
    },
    clientInformation: () => saved.client as never,
    saveClientInformation: (info) => void (saved.client = info),
    tokens: () => saved.tokens as never,
    saveTokens: (given) => void (saved.tokens = given),
    codeVerifier: () => saved.verifier as string,
    saveCodeVerifier: (given) => void (saved.verifier = given),
    redirectToAuthorization: async (url) => {
      const res = await fetch(url, { redirect: "manual" });
      const request = new URL(res.headers.get("location")!).searchParams.get("request")!;
      const { redirectTo } = (await (await allow(request, access)).json()) as {
        redirectTo: string;
      };
      code = new URL(redirectTo).searchParams.get("code")!;
    },
  };
  const url = new URL(`${origin}/api/connector/mcp`);
  // Each its own visitor, or the limit on new sign-ups stops the later tests.
  visitor += 1;
  const from = `10.0.0.${visitor}`;
  const options = {
    authProvider: provider,
    fetch: (to: string | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set("X-Forwarded-For", from);
      return fetch(to, { ...init, headers });
    },
  };
  const first = new StreamableHTTPClientTransport(url, options);
  await new Client({ name: "test", version: "1" }).connect(first).catch(() => undefined);
  await first.finishAuth(code);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(url, options));
  return {
    client,
    run: async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as Array<{ text: string }>)[0].text;
      return {
        error: result.isError === true,
        text,
        data: result.isError ? null : JSON.parse(text),
      };
    },
  };
}

const product = (extra: Record<string, unknown> = {}) =>
  ProductModel.create({
    title: "Drift Car",
    slug: `car-${randomBytes(3).toString("hex")}`,
    category: rc,
    categorySlug: "rc-car",
    price: 2500,
    compareAtPrice: 2200,
    buyingPrice: 1000,
    stock: 5,
    images: ["https://i.ibb.co/a/b.jpg"],
    ...extra,
  });
let serial = 0;
const order = (extra: Record<string, unknown> = {}) =>
  OrderModel.create({
    orderNumber: `GK-T-${(serial += 1)}`,
    customer: { name: "Rahim", phone: "01711222333", address: "House 7", district: "Dhaka" },
    items: [{ title: "Custom", unitPrice: 2000, quantity: 1 }],
    subtotal: 2000,
    total: 2000,
    dueAmount: 2000,
    status: "called_confirmed",
    ...extra,
  });

describe("signing in", () => {
  it("only sends codes to Claude or to this computer", async () => {
    expect(isAllowedRedirect(CALLBACK)).toBe(true);
    expect(isAllowedRedirect("http://localhost:3118/callback")).toBe(true);
    for (const bad of [
      "https://evil.test/cb",
      "https://claude.ai.evil.test/api/mcp/auth_callback",
      "https://claude.ai/other",
      "https://localhost.evil.test/",
      "http://localhost@evil.test/",
      "javascript:alert(1)",
    ])
      expect(isAllowedRedirect(bad)).toBe(false);
    expect((await register("https://evil.test/cb")).status).toBe(400);
  });

  it("asks for a sign-in, and says where", async () => {
    const res = await post("/api/connector/mcp", {});
    expect(res.status).toBe(401);
    const where = /resource_metadata="([^"]+)"/.exec(res.headers.get("www-authenticate")!)![1];
    const details = (await (await fetch(where)).json()) as {
      resource: string;
      authorization_servers: string[];
    };
    expect(details.resource).toBe(`${origin}/api/connector/mcp`);
    const top = await fetch(`${origin}/.well-known/oauth-authorization-server/api/connector`);
    expect(((await top.json()) as { issuer: string }).issuer).toBe(
      details.authorization_servers[0],
    );
  });

  it("needs a real admin to say yes, in JSON", async () => {
    const { page, request } = await begin();
    expect(page.origin + page.pathname).toBe("https://shop.test/connect");
    expect((await allow(request, "full", staff)).status).toBe(403);
    expect(
      (await post(`/api/admin/connector/requests/${request}/allow`, { access: "full" })).status,
    ).toBe(401);
    const asForm = await fetch(`${origin}/api/admin/connector/requests/${request}/allow`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}` },
      body: new URLSearchParams({ access: "full" }),
    });
    expect(asForm.status).toBe(415);
    const yes = new URL(
      ((await (await allow(request)).json()) as { redirectTo: string }).redirectTo,
    );
    expect(yes.origin + yes.pathname).toBe(CALLBACK);
    expect(yes.searchParams.get("state")).toBe("abc");
    expect((await allow(request)).status).toBe(404);
  });

  it("sends a refusal back to Claude", async () => {
    const { request } = await begin();
    const res = await post(`/api/admin/connector/requests/${request}/deny`, {}, admin);
    expect(((await res.json()) as { redirectTo: string }).redirectTo).toContain(
      "error=access_denied",
    );
  });

  it("lets a code work once, and checks who started", async () => {
    const { first, exchange } = await tokens();
    expect(first.access_token).toMatch(/^gkc_/);
    expect((await exchange()).status).toBe(400);
    const { client_id, request } = await begin();
    const { redirectTo } = (await (await allow(request)).json()) as { redirectTo: string };
    const stolen = await form("/api/connector/token", {
      grant_type: "authorization_code",
      client_id,
      code: new URL(redirectTo).searchParams.get("code")!,
      code_verifier: "x".repeat(50),
      redirect_uri: CALLBACK,
    });
    expect(stolen.status).toBe(400);
  });

  it("stores no token as it is", async () => {
    const { first } = await tokens();
    const stored = JSON.stringify(await ConnectorGrantModel.find().lean());
    expect(stored).not.toContain(first.access_token);
    expect(stored).not.toContain(first.refresh_token);
  });

  it("renews tokens, and ends the connection when an old one turns up later", async () => {
    const { first, refresh } = await tokens();
    const second = (await (await refresh(first.refresh_token)).json()) as Record<string, string>;
    expect(second.access_token).not.toBe(first.access_token);
    // Our reply was lost: the same token still works for a moment.
    expect((await refresh(first.refresh_token)).status).toBe(200);
    await ConnectorGrantModel.updateMany(
      {},
      { $set: { refreshedAt: new Date(Date.now() - 10 * 60_000) } },
    );
    const late = await refresh(first.refresh_token);
    expect(late.status).toBe(400);
    expect(((await late.json()) as { error: string }).error).toBe("invalid_grant");
    expect(await ConnectorGrantModel.countDocuments()).toBe(0);
  });

  it("stops at once when disconnected, expired or no longer an admin", async () => {
    const use = (token: string) => post("/api/connector/mcp", {}, token);
    const a = (await tokens()).first.access_token;
    expect((await use(a)).status).not.toBe(401);
    const list = (await (
      await fetch(`${origin}/api/admin/connector`, {
        headers: { Authorization: `Bearer ${admin}` },
      })
    ).json()) as { connections: Array<{ _id: string }> };
    await fetch(`${origin}/api/admin/connector/connections/${list.connections[0]._id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${admin}` },
    });
    expect((await use(a)).status).toBe(401);
    const b = (await tokens()).first.access_token;
    await ConnectorGrantModel.updateMany({}, { $set: { accessExpiresAt: new Date(0) } });
    expect((await use(b)).status).toBe(401);
    const c = (await tokens()).first.access_token;
    await UserModel.updateOne({ _id: adminId }, { $set: { role: "customer" } });
    expect((await use(c)).status).toBe(401);
  });

  it("does not open the rest of the admin", async () => {
    const { first } = await tokens();
    const res = await fetch(`${origin}/api/admin/users`, {
      headers: { Authorization: `Bearer ${first.access_token}` },
    });
    expect(res.status).toBe(401);
  });
});

describe("what Claude can do", () => {
  it("lists well-formed tools, and only lookups on a view connection", async () => {
    const { tools } = await (await connect()).client.listTools();
    expect(tools).toHaveLength(CONNECTOR_TOOLS.length);
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
      expect(tool.description!.length).toBeGreaterThan(40);
      expect(tool.inputSchema.type).toBe("object");
    }
    const view = await connect("view");
    const seen = (await view.client.listTools()).tools;
    expect(seen.length).toBeGreaterThan(10);
    expect(seen.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
    const tried = await view.run("createCategory", { name: "Drones" });
    expect(tried.error).toBe(true);
    expect(await CategoryModel.countDocuments()).toBe(1);
  });

  it("answers every lookup that needs no input", async () => {
    await product();
    await order();
    const { run } = await connect();
    for (const [name, args] of [
      ["getDashboard", { period: "this_month" }],
      ["getSalesReport", { period: "this_month" }],
      ["getMoneyNow", {}],
      ["getSalesSummary", { period: "today" }],
      ["getTopSellingProducts", { period: "today" }],
      ["listProducts", {}],
      ["getStockValue", {}],
      ["listCategories", {}],
      ["listCoupons", {}],
      ["listOrders", {}],
      ["listCustomers", {}],
      ["listUnpaidParcels", {}],
      ["listDamagedStock", { period: "today" }],
    ] as const)
      expect([name, (await run(name, args)).error]).toEqual([name, false]);
  });

  it("adds a category and a product, and records both", async () => {
    const { run } = await connect();
    expect((await run("createCategory", { name: "Drones" })).data.slug).toBe("drones");
    const added = await run("createProduct", {
      title: "Mini Drone 1/18",
      category: "drones",
      regularPrice: 3000,
      salePrice: 2700,
      buyingPrice: 1500,
      images: ["https://i.ibb.co/a/b.jpg"],
      variants: [
        {
          name: "Battery",
          options: [
            { value: "Single", stock: 3 },
            { value: "Double", stock: 2, regularPrice: 3400 },
          ],
        },
      ],
    });
    expect(added.data).toMatchObject({ visible: true, stock: 5 });
    const saved = await ProductModel.findById(added.data.id).lean();
    expect(saved).toMatchObject({
      slug: "mini-drone-1-18",
      price: 3000,
      compareAtPrice: 2700,
      categorySlug: "drones",
    });
    expect(saved.variants[0].options[1].price).toBe(3400);
    const log = await ConnectorActionModel.find({ ok: true }).lean();
    expect(log.map((entry) => entry.adminEmail)).toEqual([
      "admin@example.com",
      "admin@example.com",
    ]);
  });

  it("refuses doubtful products", async () => {
    await product();
    const { run } = await connect();
    const base = { title: "New Car", category: "rc-car", regularPrice: 1000 };
    expect((await run("createProduct", { ...base, salePrice: 1200 })).text).toContain(
      "must be lower",
    );
    expect((await run("createProduct", { ...base, title: "drift car" })).text).toContain(
      "already a product",
    );
    expect((await run("createProduct", { ...base, category: "nope" })).text).toContain(
      "No category",
    );
    expect(
      (await run("createProduct", { ...base, images: ["https://evil.test/a.jpg"] })).error,
    ).toBe(true);
    expect((await run("createProduct", base)).data.visible).toBe(false);
  });

  it("changes a product and keeps what it was", async () => {
    const car = await product();
    const { run } = await connect();
    expect((await run("updateProduct", { product: car.slug, regularPrice: 2100 })).text).toContain(
      "must be lower",
    );
    expect(
      (await run("updateProduct", { product: "Drift Car", salePrice: null, visible: false })).error,
    ).toBe(false);
    expect(await ProductModel.findById(car._id).lean()).toMatchObject({
      price: 2500,
      compareAtPrice: null,
      isActive: false,
    });
    expect((await ConnectorActionModel.findOne({ ok: true }).lean()).before).toMatchObject({
      compareAtPrice: 2200,
      isActive: true,
    });
  });

  it("sets stock, per option when there are options", async () => {
    const car = await product();
    const shirt = await product({
      title: "Jersey",
      stock: 7,
      variants: [
        {
          name: "Size",
          options: [
            { value: "M= Chest 38", stock: 3 },
            { value: "L= Chest 40", stock: 4 },
          ],
        },
      ],
    });
    const { run } = await connect();
    expect((await run("setStock", { product: "Drift Car", setTo: 20 })).data).toMatchObject({
      was: 5,
      now: 20,
    });
    expect((await run("setStock", { product: "Drift Car", changeBy: -30 })).error).toBe(true);
    expect((await ProductModel.findById(car._id).lean()).stock).toBe(20);
    // Sold past zero, then a delivery arrives.
    await ProductModel.updateOne({ _id: car._id }, { $set: { stock: -9 } });
    expect((await run("setStock", { product: "Drift Car", changeBy: 5 })).data).toMatchObject({
      was: -9,
      now: -4,
    });
    expect((await run("getStockValue")).data.soldBeyondStock).toBe(4);
    expect((await run("setStock", { product: "Jersey", setTo: 9 })).text).toContain(
      "Say which one",
    );
    expect(
      (await run("setStock", { product: "Jersey", option: "m", setTo: 10 })).data.totalStock,
    ).toBe(14);
    const after = await ProductModel.findById(shirt._id).lean();
    expect([after.stock, after.variants[0].options[0].stock]).toEqual([14, 10]);
  });

  it("takes an order and moves its status", async () => {
    await product({ stock: 5 });
    const { run } = await connect();
    const made = await run("createOrder", {
      customer: { name: "Karim", phone: "01811222333", address: "House 9", district: "Dhaka" },
      items: [{ product: "Drift Car", quantity: 2 }],
      discount: 100,
    });
    expect(made.data.items[0].unitPrice).toBe(2200);
    expect(made.data.total).toBe(4300 + made.data.deliveryCharge);
    const moved = await run("updateOrder", {
      order: made.data.orderNumber.toLowerCase(),
      status: "cancelled",
    });
    expect(moved.data.before.status).toBe("confirmed");
    const saved = await OrderModel.findOne({ orderNumber: made.data.orderNumber }).lean();
    expect(saved.statusHistory.at(-1)).toMatchObject({
      to: "cancelled",
      byEmail: "admin@example.com",
    });
  });

  it("books a parcel once", async () => {
    const { orderNumber } = await order();
    replies["POST /create_order"] = {
      status: 200,
      consignment: { consignment_id: 77, tracking_code: "T77", status: "in_review" },
    };
    const { run } = await connect();
    expect((await run("sendOrderToSteadfast", { order: orderNumber })).data).toMatchObject({
      consignmentId: "77",
      cashToCollect: 2000,
    });
    expect((await run("sendOrderToSteadfast", { order: orderNumber })).error).toBe(true);
    expect(sent).toBe(1);
  });

  it("finds orders by a +88 number and keeps odd searches literal", async () => {
    await order({
      customer: { name: "Rahim", phone: "+8801711222333", address: "x", district: "Dhaka" },
    });
    const { run } = await connect();
    expect((await run("listOrders", { search: "+8801711222333" })).data.total).toBe(1);
    expect((await run("listOrders", { search: ".*" })).data.total).toBe(0);
  });
});

describe("accounts by Steadfast money", () => {
  it("adds up what arrived, what it cost and what is still owed", async () => {
    const car = await product();
    const line = (quantity: number) => [
      { productId: car._id, title: "Drift Car", unitPrice: 2200, quantity },
    ];
    const parcel = (id: string, extra = {}) => ({
      provider: "steadfast",
      consignmentId: id,
      status: "delivered",
      codAmount: 2200,
      ...extra,
    });
    const paid = await order({
      items: line(1),
      total: 2200,
      dueAmount: 2200,
      status: "delivered",
      courier: parcel("1"),
    });
    await order({
      items: line(1),
      status: "returned",
      courier: parcel("2", { status: "cancelled" }),
    });
    await order({
      items: line(1),
      total: 2200,
      dueAmount: 2200,
      status: "delivered",
      courier: parcel("3"),
    });
    await order({
      items: line(1),
      total: 2200,
      dueAmount: 2200,
      courier: parcel("4", { status: "pending" }),
    });
    // Paid in full by bKash: the money and the goods both count today.
    await order({
      items: line(2),
      total: 4400,
      paidAmount: 4400,
      dueAmount: 0,
      paymentMethod: "bkash",
    });
    const paidAt = new Date().toISOString();
    replies["GET /payments"] = {
      data: [{ id: 9, amount: 2070, status: "paid", paid_at: paidAt }],
      current_page: 1,
      last_page: 1,
    };
    replies["GET /payments/9"] = {
      payment: {
        id: 9,
        amount: 2070,
        status: "paid",
        paid_at: paidAt,
        consignments: [
          {
            consignment_id: 1,
            invoice: paid.orderNumber,
            status: "delivered",
            cod_amount: 2200,
            delivery_charge: 70,
          },
          { consignment_id: 2, status: "cancelled", cod_amount: 0, delivery_charge: 60 },
        ],
      },
    };
    replies["GET /get_balance"] = { status: 200, current_balance: 500 };
    const { run } = await connect();
    const day = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
    const ads = await run("addExpense", { type: "ads", amount: 300, day, note: "Boost" });
    expect((await run("addExpense", { type: "stock", amount: 5000, day })).error).toBe(false);
    const { data } = await run("getSteadfastMoney", { period: "today" });
    expect(data.payoutsLeftToCheck).toBe(0);
    expect(data.moneyIn).toEqual({
      fromSteadfast: 2070,
      paidDirectlyByCustomers: 4400,
      total: 6470,
    });
    expect(data.steadfast).toMatchObject({
      payouts: 1,
      cashCollected: 2200,
      courierCharges: 130,
      parcels: 2,
    });
    // One car in the payout and two paid by bKash; the returned one came back.
    expect(data.costOfGoods).toBe(3000);
    // Buying stock is not a cost until it sells.
    expect(data.profit).toBe(6470 - 3000 - 300);
    const now = (await run("getMoneyNow", {})).data;
    expect(now.deliveredNotPaid).toEqual({ parcels: 1, amount: 2200 });
    expect(now.outForDelivery).toEqual({ parcels: 1, amount: 2200 });
    // Asking again changes nothing, and still answers when Steadfast is down.
    replies = {};
    const later = (await run("getSteadfastMoney", { period: "today" })).data;
    expect(later.warning).toContain("could not be asked");
    expect(later.profit).toBe(data.profit);
    const id = ads.data.added._id;
    expect((await run("changeExpense", { id, amount: 500 })).error).toBe(false);
    expect((await run("getSteadfastMoney", { period: "last_30_days" })).data.expensesTotal).toBe(
      500,
    );
    expect((await run("removeExpense", { id })).error).toBe(false);
    expect((await run("removeExpense", { id })).error).toBe(true);
    expect((await run("getSteadfastMoney", { period: "today" })).data.profit).toBe(6470 - 3000);
  });
});
