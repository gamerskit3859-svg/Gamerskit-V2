import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { tokenOf, usePeople } from "./helpers/people.js";
import { createApp } from "../src/app.js";
import { CategoryModel } from "../src/models/Category.js";
import { ProductModel } from "../src/models/Product.js";

useTestDb();
usePeople();

let server: Server;
let origin: string;
let base: string;
let other: string; // a category whose name says nothing about the product

beforeAll(() => {
  server = createApp().listen(0);
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  base = `${origin}/api/feed`;
});
afterAll(() => {
  server?.close();
});

beforeEach(async () => {
  const cars = await CategoryModel.create({ slug: "cars", name: "Cars" });
  other = String((await CategoryModel.create({ slug: "other", name: "Other" }))._id);
  const car = { category: cars._id, images: ["https://img.test/a.jpg"] };
  await ProductModel.insertMany([
    {
      ...car,
      slug: "in-stock",
      title: "In stock car",
      price: 2500,
      compareAtPrice: 2200,
      stock: 4,
    },
    { ...car, slug: "Zero stock", title: "Zero stock car", price: 1700, stock: 0 },
    { ...car, slug: "hidden", title: "Hidden car", price: 900, stock: 5, isActive: false },
    { ...car, slug: "no-photo", title: "No photo car", price: 900, stock: 5, images: [] },
  ]);
});

const tags = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<g:${name}>(.*?)</g:${name}>`, "g"))].map((match) => match[1]);

describe("GET /api/feed", () => {
  it("lists products with zero stock as available, and leaves out hidden ones", async () => {
    const xml = await (await fetch(base)).text();
    expect(tags(xml, "title").sort()).toEqual(["In stock car", "Zero stock car"]);
    expect(tags(xml, "availability")).toEqual(["in stock", "in stock"]);
  });

  it("sends the regular price, and a sale price only when there is a discount", async () => {
    const xml = await (await fetch(base)).text();
    expect(tags(xml, "price").sort()).toEqual(["1700 BDT", "2500 BDT"]);
    expect(tags(xml, "sale_price")).toEqual(["2200 BDT"]);
    expect(tags(xml, "link").some((link) => link.endsWith("/product/Zero%20stock"))).toBe(true);
  });

  it("sends every photo", async () => {
    await ProductModel.deleteMany({});
    const images = [
      "https://img.test/1.jpg",
      "https://img.test/w_1,h_1/2.jpg",
      "https://img.test/3.jpg",
    ];
    await ProductModel.create({
      slug: "photos",
      title: "Photos",
      category: other,
      price: 100,
      images,
    });
    const xml = await (await fetch(base)).text();
    expect(tags(xml, "image_link")).toEqual([images[0]]);
    expect(tags(xml, "additional_image_link")).toEqual(images.slice(1));

    const [head, row] = (await (await fetch(`${base}?format=google`)).text())
      .split("\n")
      .map((line) => line.split("\t"));
    expect(row).toHaveLength(head.length);
    expect(row[head.indexOf("additional_image_link")]).toBe(
      "https://img.test/w_1%2Ch_1/2.jpg,https://img.test/3.jpg",
    );
  });

  it("picks the right Google category, and none rather than a wrong one", async () => {
    await ProductModel.deleteMany({});
    const wanted: Record<string, string | undefined> = {
      "BMW M4 4WD RC car": "3601",
      "HStar 1:43 RC Drift Car With(Gyro)": "3601",
      "Drift Track Mouse Pad 2": "1993",
      "Spider Mask (remote version)": "5194",
      "High-Speed Gyro Ball": "3074",
      "F1 SHELL 2025": "5322",
      "Team Liquid Hand Sleeves": "5942",
      "Something new": undefined,
    };
    await ProductModel.insertMany(
      Object.keys(wanted).map((title, i) => ({
        slug: `p${i}`,
        title,
        category: other,
        price: 100,
        images: ["https://img.test/a.jpg"],
      })),
    );
    const xml = await (await fetch(base)).text();
    const got = Object.fromEntries(
      xml
        .split("<item>")
        .slice(1)
        .map((item) => [tags(item, "title")[0], tags(item, "google_product_category")[0]]),
    );
    expect(got).toEqual(wanted);
  });
});

describe("product slugs", () => {
  it("never keeps a character that would break the product page's address", async () => {
    const headers = {
      "content-type": "application/json",
      authorization: `Bearer ${tokenOf("admin")}`,
    };
    const send = (method: string, path: string, body: object) =>
      fetch(`${origin}/api/products${path}`, { method, headers, body: JSON.stringify(body) }).then(
        (res) => res.json(),
      );

    const { item } = await send("POST", "", {
      slug: "bronco-1/18-scale",
      title: "Bronco 1/18",
      category: other,
      price: 100,
    });
    expect(item.slug).toBe("bronco-1-18-scale");
    expect((await fetch(`${origin}/api/products/${item.slug}`)).status).toBe(200);

    // Saving an older product repairs its slug; other edits leave it alone.
    await ProductModel.updateOne({ _id: item._id }, { slug: "old-1/18" });
    expect((await send("PATCH", `/${item._id}`, { price: 90 })).item.slug).toBe("old-1/18");
    expect((await send("PATCH", `/${item._id}`, { slug: "old-1/18" })).item.slug).toBe("old-1-18");
  });
});
