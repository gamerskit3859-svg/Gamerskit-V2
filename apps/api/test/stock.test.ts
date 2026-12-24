import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { tokenOf, usePeople } from "./helpers/people.js";
import { createApp } from "../src/app.js";
import { CategoryModel } from "../src/models/Category.js";
import { DamagedItemModel } from "../src/models/DamagedItem.js";
import { OrderModel } from "../src/models/Order.js";
import { ProductModel } from "../src/models/Product.js";
import { StockMoveModel } from "../src/models/StockMove.js";

useTestDb();
usePeople();

let server: Server;
let base: string;
let car: string;
let shirt: string;
const token = tokenOf("staff");

beforeAll(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => {
  server?.close();
});

beforeEach(async () => {
  const category = (await CategoryModel.create({ slug: "all", name: "All" }))._id;
  const [a, b] = await ProductModel.create([
    { slug: "car", title: "Car", category, price: 2000, buyingPrice: 900, stock: 5 },
    {
      slug: "shirt",
      title: "Shirt",
      category,
      price: 700,
      buyingPrice: 300,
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
    },
  ]);
  car = String(a._id);
  shirt = String(b._id);
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const M = { Size: "M= Chest 38" };
const L = { Size: "L= Chest 40" };

/** Total, then each option. */
async function left(id: string) {
  const product = await ProductModel.findById(id).lean();
  return [
    product.stock,
    ...product.variants.flatMap((g: { options: Array<{ stock: number }> }) =>
      g.options.map((o) => o.stock),
    ),
  ];
}
const history = async () =>
  (await StockMoveModel.find().sort({ createdAt: 1, _id: 1 }).lean()).map((m) => [
    m.reason,
    m.option,
    m.change,
    m.after,
  ]);

async function order(
  items: Array<{ id: string; quantity: number; selected?: Record<string, string> }>,
) {
  const { status, body } = await call("POST", "/orders", {
    customer: { name: "Rahim", phone: "01712345678", address: "Road 1", district: "Dhaka" },
    items: items.map((line) => ({
      productId: line.id,
      title: "x",
      unitPrice: 1,
      quantity: line.quantity,
      selectedVariants: line.selected,
    })),
  });
  expect(status).toBe(201);
  return body.order._id as string;
}
const setStatus = (id: string, body: Record<string, unknown>) =>
  call("PATCH", `/orders/${id}`, body);
const sendParcel = (id: string) =>
  OrderModel.updateOne({ _id: id }, { $set: { courier: { consignmentId: "1" } } });

describe("orders and stock", () => {
  it("takes the ordered option out and puts it back when cancelled before sending", async () => {
    const id = await order([
      { id: car, quantity: 6 },
      { id: shirt, quantity: 2, selected: M },
    ]);
    expect([await left(car), await left(shirt)]).toEqual([[-1], [5, 1, 4]]);
    expect((await setStatus(id, { status: "cancelled" })).body.order.itemsBack).toBe("stock");
    expect([await left(car), await left(shirt)]).toEqual([[5], [7, 3, 4]]);
    // Saving the same status again changes nothing.
    await setStatus(id, { status: "cancelled" });
    expect(await left(car)).toEqual([5]);
    // The order goes ahead after all.
    const again = await setStatus(id, { status: "confirmed" });
    expect(again.body.order.itemsBack).toBeUndefined();
    expect([await left(car), await left(shirt)]).toEqual([[-1], [5, 1, 4]]);
    expect(await history()).toHaveLength(6);
    expect(await history()).toEqual(
      expect.arrayContaining([
        ["order", "Size: M", -2, 1],
        ["cancelled", "Size: M", 2, 3],
        ["reopened", "", -6, -1],
      ]),
    );
  });

  it("asks where a returned parcel's items went", async () => {
    const id = await order([{ id: shirt, quantity: 2, selected: L }]);
    await sendParcel(id);
    expect((await setStatus(id, { status: "returned" })).body.order.itemsBack).toBe("waiting");
    expect(await left(shirt)).toEqual([5, 3, 2]);
    expect((await call("GET", "/admin/stock")).body.returns).toHaveLength(1);

    await setStatus(id, { itemsBack: "damaged" });
    expect(await left(shirt)).toEqual([5, 3, 2]);
    expect(await DamagedItemModel.find().lean()).toMatchObject([
      { option: "Size: L", quantity: 2, totalCost: 600 },
    ]);

    // A mistake: they can be sold after all.
    await setStatus(id, { itemsBack: "stock" });
    expect(await left(shirt)).toEqual([7, 3, 4]);
    expect(await DamagedItemModel.countDocuments()).toBe(0);
    await setStatus(id, { itemsBack: "damaged" });
    expect(await left(shirt)).toEqual([5, 3, 2]);
    expect((await call("GET", "/admin/stock")).body.returns).toHaveLength(0);

    // It was delivered: the loss goes too.
    await setStatus(id, { status: "delivered" });
    expect([await left(shirt), await DamagedItemModel.countDocuments()]).toEqual([[5, 3, 2], 0]);
    expect((await setStatus(id, { itemsBack: "stock" })).status).toBe(400);
  });

  it("puts items back once when two people cancel at the same moment", async () => {
    const id = await order([{ id: car, quantity: 2 }]);
    await Promise.all([1, 2, 3, 4].map(() => setStatus(id, { status: "cancelled" })));
    expect(await left(car)).toEqual([5]);
  });

  it("leaves orders that ended before this was tracked alone", async () => {
    const id = await order([{ id: car, quantity: 2 }]);
    await OrderModel.updateOne({ _id: id }, { $set: { status: "returned" } });
    await setStatus(id, { status: "cancelled" });
    await setStatus(id, { status: "delivered" });
    expect(await left(car)).toEqual([3]);
  });

  it("follows an edited order", async () => {
    const id = await order([{ id: shirt, quantity: 2, selected: M }]);
    const { status } = await call("PUT", `/orders/${id}`, {
      customer: { name: "Rahim", phone: "01712345678", address: "Road 1" },
      items: [
        { productId: shirt, title: "Shirt", unitPrice: 700, quantity: 1, selectedVariants: L },
      ],
      shippingFee: 0,
      discount: 0,
      paidAmount: 0,
      paymentMethod: "cod",
    });
    expect(status).toBe(200);
    expect(await left(shirt)).toEqual([6, 3, 3]);
  });
});

describe("the stock page", () => {
  it("lists what sells and what is not sent yet", async () => {
    await order([{ id: shirt, quantity: 2, selected: M }]);
    const sent = await order([{ id: shirt, quantity: 1, selected: M }]);
    await sendParcel(sent);
    await setStatus(await order([{ id: car, quantity: 1 }]), { status: "cancelled" });
    const { body } = await call("GET", "/admin/stock");
    expect(body.items).toHaveLength(2);
    expect(body.sold).toEqual({ [shirt]: { total: 3, options: { "Size|M= Chest 38": 3 } } });
    expect(body.notSent[shirt].total).toBe(2);
    expect((await fetch(`${base}/admin/stock`)).status).toBe(401);
  });

  it("adjusts one option by an amount or to a number", async () => {
    expect(
      (await call("POST", "/admin/stock/adjust", { productId: shirt, selected: M, change: 2 })).body
        .item.stock,
    ).toBe(9);
    await call("POST", "/admin/stock/adjust", { productId: shirt, selected: L, to: 0 });
    await call("POST", "/admin/stock/adjust", { productId: car, to: 5 }); // no change, so no history
    expect(await left(shirt)).toEqual([5, 5, 0]);
    expect(await history()).toEqual([
      ["adjusted", "Size: M", 2, 5],
      ["adjusted", "Size: L", -4, 0],
    ]);
    expect(
      (await call("POST", "/admin/stock/adjust", { productId: shirt, change: 1 })).status,
    ).toBe(409);
    expect((await call("POST", "/admin/stock/adjust", { productId: car })).status).toBe(400);
  });

  it("puts right a total that had drifted from its options", async () => {
    await ProductModel.updateOne({ _id: shirt }, { $set: { stock: -20 } });
    await call("POST", "/admin/stock/adjust", { productId: shirt, selected: M, change: 1 });
    expect(await left(shirt)).toEqual([8, 4, 4]);
  });

  it("adds a delivery and remembers what it cost", async () => {
    const { status, body } = await call("POST", "/admin/stock/arrived", {
      note: "Chawkbazar",
      lines: [
        { productId: car, quantity: 10, buyingPrice: 950 },
        { productId: shirt, selected: M, quantity: 4 },
        { productId: shirt, selected: L, quantity: 1 },
      ],
    });
    expect([status, body.units]).toEqual([201, 15]);
    expect([await left(car), await left(shirt)]).toEqual([[15], [12, 7, 5]]);
    expect((await ProductModel.findById(car).lean()).buyingPrice).toBe(950);
    expect((await ProductModel.findById(shirt).lean()).buyingPrice).toBe(300);
    const { body: log } = await call("GET", `/admin/stock/history?product=${car}`);
    expect(log).toMatchObject({
      hasMore: false,
      items: [
        {
          reason: "arrived",
          change: 10,
          after: 15,
          unitCost: 950,
          note: "Chawkbazar",
          byEmail: "staff@example.com",
        },
      ],
    });
  });

  it("leaves units that still have to be sent out of a shelf count", async () => {
    await order([{ id: shirt, quantity: 2, selected: M }]);
    await sendParcel(await order([{ id: car, quantity: 1 }]));
    const { body } = await call("POST", "/admin/stock/count", {
      lines: [
        { productId: shirt, selected: M, counted: 1 },
        { productId: car, counted: 4 },
      ],
    });
    expect(body).toEqual({ counted: 2, changed: 1 });
    expect([await left(shirt), await left(car)]).toEqual([[3, -1, 4], [4]]);
  });

  it("writes off one damaged option", async () => {
    expect((await call("POST", `/admin/products/${shirt}/damage`, { quantity: 1 })).status).toBe(
      400,
    );
    expect(
      (
        await call("POST", `/admin/products/${shirt}/damage`, {
          quantity: 1,
          selected: M,
          reason: "Torn",
        })
      ).status,
    ).toBe(201);
    expect(await left(shirt)).toEqual([6, 2, 4]);
    expect(await DamagedItemModel.findOne().lean()).toMatchObject({
      option: "Size: M",
      totalCost: 300,
    });
  });
});

describe("the edit page", () => {
  it("keeps orders that came in while it was open", async () => {
    const product = await ProductModel.findById(shirt).lean();
    const stockSeen = { stock: 7, options: { "Size|M= Chest 38": 3, "Size|L= Chest 40": 4 } };
    await order([{ id: shirt, quantity: 2, selected: M }]);
    const [group] = product.variants;
    // Typed: L from 4 to 10. M was left at 3, but two have sold since.
    const variants = [
      { name: "Size", options: [group.options[0], { ...group.options[1], stock: 10 }] },
    ];
    await call("PATCH", `/products/${shirt}`, { title: "Shirt", variants, stock: 7, stockSeen });
    expect(await left(shirt)).toEqual([11, 1, 10]);
    await call("PATCH", `/products/${car}`, {
      variants: [],
      stock: 8,
      stockSeen: { stock: 6, options: {} },
    });
    expect(await left(car)).toEqual([7]);
    expect((await history()).slice(1)).toEqual([
      ["edited", "Size: L", 6, 10],
      ["edited", "", 2, 7],
    ]);
  });

  it("does not touch stock when only the visibility changes", async () => {
    await call("PATCH", `/products/${shirt}`, { isActive: false });
    expect([await left(shirt), await history()]).toEqual([[7, 3, 4], []]);
  });
});
