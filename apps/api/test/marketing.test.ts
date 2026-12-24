import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { createApp } from "../src/app.js";
import { env } from "../src/env.js";
import { signToken } from "../src/lib/auth.js";
import { forgetMarketing } from "../src/lib/marketing.js";
import { lock, unlock } from "../src/lib/secret-box.js";
import { MarketingModel } from "../src/models/Marketing.js";
import { ProductModel } from "../src/models/Product.js";
import { UserModel } from "../src/models/User.js";

useTestDb();

let server: Server;
let base: string;
let owner: string;
let staff: string;

/** What was sent to the ad companies, and what they answer. */
type Sent = { url: string; headers: Record<string, string>; body: Record<string, any> };
let sent: Sent[] = [];
let answer: () => Response;
const realFetch = globalThis.fetch;

beforeAll(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server?.close();
});
beforeEach(async () => {
  forgetMarketing();
  sent = [];
  answer = () => Response.json({ code: 0, message: "OK" });
  env.FB_PIXEL_ID = "649455848240895";
  env.FB_CAPI_TOKEN = "";
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (String(url).startsWith(base)) return realFetch(url, init);
    sent.push({
      url: String(url),
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)),
    });
    return answer();
  });
  const make = async (role: "admin" | "staff") => {
    const user = await UserModel.create({
      email: `${role}@shop.test`,
      name: role,
      passwordHash: "x",
      role,
    });
    return signToken({ sub: String(user._id), email: user.email, role });
  };
  owner = await make("admin");
  staff = await make("staff");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const call = async (method: string, path: string, body?: unknown, auth = owner) => {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

const TOKEN = "EAAGtestTokenThatIsLongEnough1234567890";
const TIKTOK = "C4A1B2C3D4E5F6G7H8I9";
const cartEvent = {
  event_name: "AddToCart",
  event_id: "evt-1",
  event_source_url: "https://gamerskitbd.com/product/car",
  user_data: { email: " Buyer@Shop.test ", phone: "01712-345678", ttclid: "click", fbp: "fb.1" },
  custom_data: {
    value: 2300,
    content_ids: ["p1"],
    contents: [{ id: "p1", name: "RC car", quantity: 1, item_price: 2300 }],
  },
};

describe("marketing settings", () => {
  it("keeps today's pixel until something is saved", async () => {
    const { body } = await call("GET", "/settings/tags", undefined, "");
    expect(body).toEqual({
      facebook: { pixelIds: ["649455848240895"] },
      google: null,
      tiktok: null,
    });
  });

  it("is for the owner only", async () => {
    expect((await call("GET", "/admin/marketing", undefined, staff)).status).toBe(403);
    expect((await call("GET", "/admin/marketing", undefined, "")).status).toBe(401);
    const put = await call("PUT", "/admin/marketing/google", { isOn: false }, staff);
    expect(put.status).toBe(403);
  });

  it("stores a token locked and never shows it again", async () => {
    const saved = await call("PUT", "/admin/marketing/tiktok", {
      isOn: true,
      pixels: [{ pixelId: TIKTOK.toLowerCase(), token: TOKEN }],
    });
    expect(saved.body.tiktok).toEqual({
      isOn: true,
      pixels: [{ pixelId: TIKTOK, hasToken: true, lastSent: null }],
    });
    const stored = await MarketingModel.findOne().lean();
    expect(JSON.stringify(stored)).not.toContain(TOKEN);
    const everything = [
      await call("GET", "/admin/marketing"),
      await call("GET", "/settings/tags", undefined, ""),
    ];
    expect(JSON.stringify(everything)).not.toContain(TOKEN);
    expect(everything[1]!.body.tiktok).toEqual({ pixelIds: [TIKTOK] });
  });

  it("keeps the token when only the ID is saved, and removes it on request", async () => {
    const save = async (token?: string | null) => {
      const body = { isOn: true, pixels: [{ pixelId: TIKTOK, token }] };
      return (await call("PUT", "/admin/marketing/tiktok", body)).body.tiktok.pixels[0].hasToken;
    };
    expect(await save(TOKEN)).toBe(true);
    expect(await save()).toBe(true);
    expect(await save(null)).toBe(false);
  });

  it("does not give the server's token to another pixel", async () => {
    env.FB_CAPI_TOKEN = TOKEN;
    expect((await call("GET", "/admin/marketing")).body.facebook.pixels[0].hasToken).toBe(true);
    const other = await call("PUT", "/admin/marketing/facebook", {
      isOn: true,
      pixels: [{ pixelId: "123456789012345" }],
    });
    expect(other.body.facebook.pixels[0].hasToken).toBe(false);
  });

  it("can be turned off", async () => {
    await call("PUT", "/admin/marketing/facebook", {
      isOn: false,
      pixels: [{ pixelId: "649455848240895" }],
    });
    expect((await call("GET", "/settings/tags", undefined, "")).body.facebook).toBeNull();
  });

  it("takes Google's ID and label the way Google shows them", async () => {
    const { body } = await call("PUT", "/admin/marketing/google", {
      isOn: true,
      adsId: " AW-123456789/AbC-D_efG12 ",
      purchaseLabel: "",
      analyticsId: "g-ab12cd34ef",
    });
    expect(body.google).toEqual({
      isOn: true,
      adsId: "AW-123456789",
      purchaseLabel: "AbC-D_efG12",
      analyticsId: "G-AB12CD34EF",
    });
  });

  it.each([
    ["facebook", { isOn: true, pixels: [{ pixelId: "12345');alert(1)//" }] }, "only numbers"],
    ["facebook", { isOn: true, pixels: [{ pixelId: "" }] }, "Add the pixel ID"],
    ["facebook", { isOn: true, pixels: [{ pixelId: "", token: TOKEN }] }, "belongs to"],
    [
      "facebook",
      { isOn: true, pixels: [{ pixelId: "123456789012345" }, { pixelId: " 123456789012345" }] },
      "twice",
    ],
    ["tiktok", { isOn: true, pixels: [{ pixelId: "abc" }] }, "TikTok pixel ID"],
    ["tiktok", { isOn: true, pixels: [{ pixelId: TIKTOK, token: "short" }] }, "access token"],
    ["google", { isOn: true, adsId: "UA-1234", purchaseLabel: "", analyticsId: "" }, "AW-"],
    [
      "google",
      { isOn: true, adsId: "", purchaseLabel: "", analyticsId: "" },
      "before turning it on",
    ],
    [
      "google",
      { isOn: true, adsId: "", purchaseLabel: "AbCdEf", analyticsId: "G-AB12CD34EF" },
      "label belongs",
    ],
  ])("refuses a wrong %s setup %#", async (platform, body, reason) => {
    const res = await call("PUT", `/admin/marketing/${platform}`, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(reason);
  });

  it("opens only with the same key", () => {
    const locked = lock(TOKEN);
    expect(unlock(locked)).toBe(TOKEN);
    const secret = env.JWT_SECRET;
    env.JWT_SECRET = "another";
    expect(unlock(locked)).toBe("");
    env.JWT_SECRET = secret;
  });
});

describe("events from the server", () => {
  const connect = async () => {
    await call("PUT", "/admin/marketing/facebook", {
      isOn: true,
      pixels: [{ pixelId: "123456789012345", token: TOKEN }],
    });
    await call("PUT", "/admin/marketing/tiktok", {
      isOn: true,
      pixels: [{ pixelId: TIKTOK, token: TOKEN }],
    });
  };

  it("sends nothing without a token", async () => {
    await call("POST", "/fb/event", cartEvent, "");
    expect(sent).toHaveLength(0);
  });

  it("sends one event to both, with the customer hashed", async () => {
    await connect();
    await call("POST", "/fb/event", cartEvent, "");
    expect(sent).toHaveLength(2);
    const facebook = sent.find(({ url }) => url.includes("facebook"))!;
    const tiktok = sent.find(({ url }) => url.includes("tiktok"))!;
    expect(facebook.url).toBe("https://graph.facebook.com/v27.0/123456789012345/events");
    expect(facebook.body.data[0]).toMatchObject({
      event_name: "AddToCart",
      event_id: "evt-1",
      action_source: "website",
      custom_data: { value: 2300, currency: "BDT", content_type: "product", num_items: 1 },
    });
    expect(tiktok.headers["Access-Token"]).toBe(TOKEN);
    expect(tiktok.body).toMatchObject({
      event_source: "web",
      event_source_id: TIKTOK,
      data: [
        {
          event: "AddToCart",
          event_id: "evt-1",
          user: { ttclid: "click" },
          properties: { contents: [{ content_id: "p1", price: 2300 }] },
        },
      ],
    });
    expect(JSON.stringify(sent)).not.toMatch(/Buyer@|buyer@|1712/);
  });

  it("sends to several pixels, each with its own token", async () => {
    const [first, second, noToken] = ["111111111111111", "222222222222222", "333333333333333"];
    const other = `${TOKEN}other`;
    const save = (pixels: object[]) =>
      call("PUT", "/admin/marketing/facebook", { isOn: true, pixels });
    await save([
      { pixelId: first, token: TOKEN },
      { pixelId: second, token: other },
      { pixelId: noToken },
    ]);
    expect((await call("GET", "/settings/tags", undefined, "")).body.facebook).toEqual({
      pixelIds: [first, second, noToken],
    });
    answer = () => Response.json({ error: { message: "No" } }, { status: 400 });
    await call("POST", "/fb/event", cartEvent, "");
    expect(sent.map(({ url, body }) => [url.split("/")[4], body.access_token]).sort()).toEqual([
      [first, TOKEN],
      [second, other],
    ]);
    const { pixels } = (await call("GET", "/admin/marketing")).body.facebook;
    expect(pixels.map((pixel: any) => pixel.lastSent?.ok)).toEqual([false, false, undefined]);

    // Taking one away takes its token along; the others keep theirs.
    const left = (await save([{ pixelId: second }])).body.facebook.pixels;
    expect(left).toMatchObject([{ pixelId: second, hasToken: true }]);
    const again = (await save([{ pixelId: first }, { pixelId: second }])).body.facebook.pixels;
    expect(again).toMatchObject([
      { pixelId: first, hasToken: false, lastSent: null },
      { pixelId: second, hasToken: true },
    ]);
  });

  it("leaves out what TikTok has no name for", async () => {
    await connect();
    await call("POST", "/fb/event", { event_name: "Lead", event_id: "evt-2" }, "");
    expect(sent.map(({ url }) => url)).toEqual([expect.stringContaining("facebook")]);
  });

  it("remembers a refusal, without the token Meta repeats", async () => {
    await connect();
    answer = () =>
      Response.json({ error: { message: `Malformed access token ${TOKEN}` } }, { status: 400 });
    expect((await call("POST", "/fb/event", cartEvent, "")).status).toBe(200);
    const { body } = await call("GET", "/admin/marketing");
    expect(body.facebook.pixels[0].lastSent).toMatchObject({
      ok: false,
      message: "Malformed access token …",
    });
  });

  it("sees TikTok's refusal inside an answer marked 200", async () => {
    await connect();
    answer = () => Response.json({ code: 40105, message: "Access token is incorrect" });
    const { body } = await call("POST", "/admin/marketing/tiktok/test", {
      pixelId: TIKTOK,
      testCode: "TEST12345",
    });
    expect(body).toEqual({ ok: false, message: "Access token is incorrect" });
  });

  it("marks a test event as one", async () => {
    await connect();
    const { body } = await call("POST", "/admin/marketing/facebook/test", {
      pixelId: "123456789012345",
      testCode: "TEST12345",
    });
    expect(body.ok).toBe(true);
    expect(sent[0]!.body.test_event_code).toBe("TEST12345");
    const missing = await call("POST", "/admin/marketing/facebook/test", {
      pixelId: "123456789012345",
      testCode: "",
    });
    expect(missing.status).toBe(400);
  });

  it("reports an order once to each, with the browser's event id", async () => {
    await connect();
    const sticker = await ProductModel.create({
      title: "Sticker",
      slug: "sticker",
      category: "665f0000000000000000000a",
      price: 100,
    });
    const productId = String(sticker._id);
    const order = await call(
      "POST",
      "/orders",
      {
        customer: {
          name: "Test Buyer",
          phone: "01712345678",
          address: "Road 1",
          district: "Dhaka",
          thana: "Gulshan",
        },
        items: [{ productId, title: "Sticker", unitPrice: 100, quantity: 2 }],
        source: "storefront",
        eventId: "order-event",
        ttclid: "click",
      },
      "",
    );
    expect(order.status).toBe(201);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    const events = sent.map(({ body }) => body.data[0]);
    expect(events.map((event) => event.event_name ?? event.event).sort()).toEqual([
      "CompletePayment",
      "Purchase",
    ]);
    expect(events.every((event) => event.event_id === "order-event")).toBe(true);
  });
});
