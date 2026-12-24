import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { createApp } from "../src/app.js";
import { CategoryModel } from "../src/models/Category.js";
import { ProductModel } from "../src/models/Product.js";

useTestDb();

let server: Server;
let base: string;

beforeAll(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/products`;
});
afterAll(() => {
  server?.close();
});

beforeEach(async () => {
  await ProductModel.init(); // the text index, for ?q=
  const cars = await CategoryModel.create({ slug: "cars", name: "Cars" });
  const drift = await CategoryModel.create({ slug: "drift", name: "Drift", parentId: cars._id });
  const shirts = await CategoryModel.create({ slug: "shirts", name: "Shirts" });
  const at = (day: number) => new Date(Date.UTC(2026, 0, day));
  await ProductModel.insertMany([
    // Regular price is the highest of the cars, but it sells for the least.
    {
      slug: "sale-car",
      title: "Sale car",
      category: cars._id,
      price: 3000,
      compareAtPrice: 500,
      createdAt: at(1),
    },
    {
      slug: "mid-car",
      title: "Mid car",
      category: cars._id,
      price: 1000,
      isFeatured: true,
      createdAt: at(2),
    },
    {
      slug: "drift-car",
      title: "Drift car",
      category: drift._id,
      price: 2000,
      freeDelivery: true,
      createdAt: at(3),
    },
    // A "discount" above the price is ignored everywhere, so not on sale.
    {
      slug: "shirt",
      title: "Shirt",
      category: shirts._id,
      price: 700,
      compareAtPrice: 900,
      createdAt: at(4),
    },
    {
      slug: "hidden",
      title: "Hidden car",
      category: cars._id,
      price: 1,
      isActive: false,
      createdAt: at(5),
    },
  ]);
});

async function slugs(query: string) {
  const res = await fetch(`${base}?${query}`);
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.total).toBeGreaterThanOrEqual(body.items.length);
  return body.items.map((item: { slug: string }) => item.slug);
}

describe("GET /api/products for shoppers", () => {
  it("sorts by the price actually paid, inside a category and its subcategories", async () => {
    expect(await slugs("category=cars&sort=price_asc")).toEqual([
      "sale-car",
      "mid-car",
      "drift-car",
    ]);
    expect(await slugs("category=cars&sort=price_desc")).toEqual([
      "drift-car",
      "mid-car",
      "sale-car",
    ]);
  });

  it("puts featured first by default, and newest first on request", async () => {
    expect(await slugs("")).toEqual(["mid-car", "shirt", "drift-car", "sale-car"]);
    expect(await slugs("sort=latest")).toEqual(["shirt", "drift-car", "mid-car", "sale-car"]);
  });

  it("filters by real discounts and free delivery", async () => {
    expect(await slugs("onSale=true")).toEqual(["sale-car"]);
    expect(await slugs("freeDelivery=true")).toEqual(["drift-car"]);
    expect(await slugs("onSale=true&sort=price_asc")).toEqual(["sale-car"]);
  });

  it("pages a price sort, searches with one, and never leaks private fields", async () => {
    expect(await slugs("sort=price_asc&limit=2&page=2")).toEqual(["mid-car", "drift-car"]);
    expect(await slugs("q=car&sort=price_asc")).toEqual(["sale-car", "mid-car", "drift-car"]);
    const body = await (await fetch(`${base}?sort=price_asc`)).json();
    for (const key of ["stock", "buyingPrice", "paidPrice"])
      expect(body.items[0]).not.toHaveProperty(key);
  });

  it("accepts a category id as well as its slug", async () => {
    const cars = await CategoryModel.findOne({ slug: "cars" }).lean();
    expect(await slugs(`category=${cars!._id}`)).toEqual(await slugs("category=cars"));
    expect(await slugs(`category=${"0".repeat(24)}`)).toEqual([]);
  });

  it("ignores stock sorts and answers an unknown category with an empty list", async () => {
    expect(await slugs("sort=stock_asc")).toEqual(await slugs(""));
    expect(await slugs("category=nope")).toEqual([]);
  });
});
