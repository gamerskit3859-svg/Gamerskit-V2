import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { createApp } from "../src/app.js";
import { SiteSettingsModel } from "../src/models/SiteSettings.js";
import { UserModel } from "../src/models/User.js";
import { signToken } from "../src/lib/auth.js";

useTestDb();

let server: Server;
let base: string;
let token: string;

beforeAll(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/settings`;
});
afterAll(() => {
  server?.close();
});
beforeEach(async () => {
  const user = await UserModel.create({
    email: "owner@shop.test",
    name: "Owner",
    passwordHash: "x",
    role: "admin",
  });
  token = signToken({ sub: String(user._id), email: user.email, role: "admin" });
});

const call = async (method: string, path: string, body?: unknown, auth = token) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};

const picture = "https://res.cloudinary.com/demo/image/upload/v1/offer.jpg";
const popup = {
  isActive: true,
  imageUrl: picture,
  publicId: "offer",
  title: "Eid offer",
  link: "/shop?category=rc-car",
  delaySeconds: 2,
  frequency: "day",
};

describe("home page media", () => {
  it("is empty before anything is set up", async () => {
    const { status, body } = await call("GET", "/home-media", undefined, "");
    expect(status).toBe(200);
    expect(body).toEqual({ offers: [], offerPosition: "after-featured", popup: null });
  });

  it("shows active offers in order", async () => {
    const first = await call("POST", "/shop-banners", {
      imageUrl: picture,
      title: "One",
      link: "/shop",
    });
    const second = await call("POST", "/shop-banners", { imageUrl: picture, title: "Two" });
    const hidden = await call("POST", "/shop-banners", { imageUrl: picture, title: "Hidden" });
    expect([first.status, second.status, hidden.status]).toEqual([201, 201, 201]);
    await call("PATCH", `/shop-banners/${hidden.body.item._id}`, { isActive: false });

    const names = (items: Array<{ title: string }>) => items.map((item) => item.title);
    expect(names((await call("GET", "/home-media", undefined, "")).body.offers)).toEqual([
      "One",
      "Two",
    ]);
    expect(names((await call("GET", "/home-media/admin")).body.offers)).toEqual([
      "One",
      "Two",
      "Hidden",
    ]);
  });

  it("keeps a banner's other details when only one is changed", async () => {
    const { body } = await call("POST", "/shop-banners", {
      imageUrl: picture,
      publicId: "offer",
      mobileImageUrl: picture,
      title: "One",
      link: "/shop",
    });
    const changed = await call("PATCH", `/shop-banners/${body.item._id}`, { isActive: false });
    expect(changed.body.item).toMatchObject({
      publicId: "offer",
      mobileImageUrl: picture,
      title: "One",
      link: "/shop",
      isActive: false,
    });
    const cleared = await call("PATCH", `/shop-banners/${body.item._id}`, { mobileImageUrl: "" });
    expect(cleared.body.item.mobileImageUrl).toBe("");
  });

  it("carries over a Shop banner saved before links existed", async () => {
    await SiteSettingsModel.collection.insertOne({
      key: "global",
      shopBanners: [{ imageUrl: picture, publicId: "old", order: 0, isActive: true }],
    });
    const { body } = await call("GET", "/home-media", undefined, "");
    expect(body.offers).toHaveLength(1);
    expect(body.popup).toBeNull();
    const admin = await call("GET", "/home-media/admin");
    expect(admin.body.popup).toMatchObject({ isActive: false, frequency: "day" });
  });

  it("saves where the offers sit", async () => {
    expect((await call("PUT", "/offer-position", { offerPosition: "after-tiles" })).status).toBe(
      200,
    );
    expect((await call("GET", "/home-media", undefined, "")).body.offerPosition).toBe(
      "after-tiles",
    );
    expect((await call("PUT", "/offer-position", { offerPosition: "top" })).status).toBe(400);
  });

  it("shows the popup only while it is on", async () => {
    expect((await call("PUT", "/popup", popup)).status).toBe(200);
    expect((await call("GET", "/home-media", undefined, "")).body.popup).toMatchObject(popup);
    await call("PUT", "/popup", { ...popup, isActive: false });
    expect((await call("GET", "/home-media", undefined, "")).body.popup).toBeNull();
    expect((await call("GET", "/home-media/admin")).body.popup.title).toBe("Eid offer");
  });

  it("refuses a popup with no picture, unsafe links and strangers", async () => {
    expect((await call("PUT", "/popup", { ...popup, imageUrl: "" })).status).toBe(400);
    for (const link of ["javascript:alert(1)", "//evil.test", "/\\evil.test", "shop"]) {
      expect((await call("PUT", "/popup", { ...popup, link })).status).toBe(400);
      expect((await call("POST", "/shop-banners", { imageUrl: picture, link })).status).toBe(400);
    }
    expect((await call("PUT", "/popup", popup, "")).status).toBe(401);
    expect((await call("GET", "/home-media/admin", undefined, "")).status).toBe(401);
    expect(
      (await call("PUT", "/offer-position", { offerPosition: "after-tiles" }, "")).status,
    ).toBe(401);
  });
});
