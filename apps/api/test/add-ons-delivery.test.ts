import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { createApp } from "../src/app.js";
import { getOrderDeliveryCharge } from "../src/lib/delivery.js";
import { CategoryModel } from "../src/models/Category.js";
import { ProductModel } from "../src/models/Product.js";

useTestDb();

let server: Server;
let base: string;

beforeAll(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/products/add-ons`;
});
afterAll(() => {
  server?.close();
});

describe("getOrderDeliveryCharge", () => {
  it("is free as soon as one item has free delivery", () => {
    const mixed = [{ freeDelivery: false }, { freeDelivery: true }];
    expect(getOrderDeliveryCharge(mixed, "Rajshahi")).toBe(0);
    expect(getOrderDeliveryCharge([{ freeDelivery: true }], "Dhaka City")).toBe(0);
  });

  it("charges by district otherwise", () => {
    const paid = [{ freeDelivery: false }, {}];
    expect(getOrderDeliveryCharge(paid, "Dhaka City")).toBe(70);
    expect(getOrderDeliveryCharge(paid, "Dhaka Sub-Urban")).toBe(100);
    expect(getOrderDeliveryCharge(paid, "Rajshahi")).toBe(130);
    expect(getOrderDeliveryCharge([], "Rajshahi")).toBe(130);
  });
});

describe("GET /api/products/add-ons", () => {
  async function setup() {
    const cars = await CategoryModel.create({ slug: "cars", name: "Cars" });
    const drift = await CategoryModel.create({ slug: "drift", name: "Drift", parentId: cars._id });
    const make = (slug: string, more = {}) =>
      ProductModel.create({
        slug,
        title: slug,
        category: drift._id,
        price: 100,
        stock: 5,
        ...more,
      });
    const [battery, charger, hidden] = await Promise.all([
      make("battery"),
      make("charger"),
      make("hidden", { isActive: false }),
    ]);
    await CategoryModel.updateOne(
      { _id: cars._id },
      { addOns: [charger._id, battery._id, hidden._id] },
    );
    const plain = await make("plain-car");
    const special = await make("special-car", { addOns: [battery._id] });
    return { battery, charger, plain, special };
  }
  const slugs = async (...ids: unknown[]) => {
    const res = await fetch(`${base}?ids=${ids.join(",")}`);
    expect(res.status).toBe(200);
    const { items } = await res.json();
    for (const item of items) expect(item).not.toHaveProperty("stock");
    return items.map((item: { slug: string }) => item.slug);
  };

  it("uses the product's own list, else the nearest category's, hidden ones left out", async () => {
    const { plain, special } = await setup();
    expect(await slugs(special._id)).toEqual(["battery"]);
    expect(await slugs(plain._id)).toEqual(["charger", "battery"]);
  });

  it("merges a cart's add-ons without repeating what is already in it", async () => {
    const { plain, special, battery } = await setup();
    expect(await slugs(special._id, plain._id)).toEqual(["battery", "charger"]);
    expect(await slugs(plain._id, battery._id)).toEqual(["charger"]);
  });

  it("copes with no ids and with junk", async () => {
    expect(await slugs()).toEqual([]);
    expect(await slugs("nope", "0".repeat(24))).toEqual([]);
  });
});
