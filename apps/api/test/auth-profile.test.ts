import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "./helpers/db.js";
import { createApp } from "../src/app.js";
import { UserModel } from "../src/models/User.js";
import {
  comparePassword,
  ensureAdmin,
  hashPassword,
  signToken,
  verifyToken,
} from "../src/lib/auth.js";
import { env } from "../src/env.js";

useTestDb();

let server: Server;
let base: string;
let token: string;
let userId: string;

beforeAll(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth`;
});

afterAll(() => {
  server?.close();
});

beforeEach(async () => {
  const user = await UserModel.create({
    email: "owner@shop.test",
    name: "Owner",
    phone: "01700000000",
    passwordHash: await hashPassword("old-password"),
    role: "admin",
  });
  userId = String(user._id);
  token = signToken({ sub: userId, email: user.email, role: "admin" });
});

const call = (method: string, path: string, body?: unknown, auth = token) =>
  fetch(`${base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(auth ? { authorization: `Bearer ${auth}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("PATCH /api/auth/me", () => {
  it("updates name and phone without a password", async () => {
    const res = await call("PATCH", "/me", { name: "Nasif", phone: "01800000000" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user).toMatchObject({ name: "Nasif", phone: "01800000000", hasPassword: true });
    expect(body.user.passwordHash).toBeUndefined();
    const saved = await UserModel.findById(userId).lean<{ name: string; phone: string }>();
    expect(saved).toMatchObject({ name: "Nasif", phone: "01800000000" });
  });

  it("needs the current password to change the email, then reissues the session", async () => {
    const wrong = await call("PATCH", "/me", { email: "new@shop.test", currentPassword: "nope" });
    expect(wrong.status).toBe(400);
    expect((await UserModel.findById(userId).lean<{ email: string }>())?.email).toBe(
      "owner@shop.test",
    );

    const res = await call("PATCH", "/me", {
      email: "new@shop.test",
      currentPassword: "old-password",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.email).toBe("new@shop.test");
    expect(verifyToken(body.token)?.email).toBe("new@shop.test");
    expect(res.headers.get("set-cookie")).toContain("gk_session=");
  });

  it("refuses an email another account uses", async () => {
    await UserModel.create({ email: "taken@shop.test", role: "customer" });
    const res = await call("PATCH", "/me", {
      email: "taken@shop.test",
      currentPassword: "old-password",
    });
    expect(res.status).toBe(409);
  });

  it("requires a signed-in user", async () => {
    const res = await call("PATCH", "/me", { name: "x" }, "");
    expect(res.status).toBe(401);
  });
});

describe("POST /api/auth/me/password", () => {
  it("changes the password when the current one is right", async () => {
    const res = await call("POST", "/me/password", {
      currentPassword: "old-password",
      newPassword: "brand-new-pass",
    });
    expect(res.status).toBe(200);
    const saved = await UserModel.findById(userId).lean<{ passwordHash: string }>();
    expect(await comparePassword("brand-new-pass", saved!.passwordHash)).toBe(true);
  });

  it("rejects a wrong current password, a short one, and the same one", async () => {
    const wrong = await call("POST", "/me/password", {
      currentPassword: "nope",
      newPassword: "brand-new-pass",
    });
    const short = await call("POST", "/me/password", {
      currentPassword: "old-password",
      newPassword: "short",
    });
    const same = await call("POST", "/me/password", {
      currentPassword: "old-password",
      newPassword: "old-password",
    });
    expect([wrong.status, short.status, same.status]).toEqual([400, 400, 400]);
    const saved = await UserModel.findById(userId).lean<{ passwordHash: string }>();
    expect(await comparePassword("old-password", saved!.passwordHash)).toBe(true);
  });

  it("lets a Google or Facebook account set its first password", async () => {
    const oauth = await UserModel.create({ email: "g@shop.test", googleId: "g-1", role: "staff" });
    const oauthToken = signToken({ sub: String(oauth._id), email: oauth.email, role: "staff" });
    const res = await call("POST", "/me/password", { newPassword: "first-password" }, oauthToken);
    expect(res.status).toBe(200);
    expect((await res.json()).user.hasPassword).toBe(true);
  });
});

describe("ensureAdmin", () => {
  it("does not recreate the default admin once an admin changed their email", async () => {
    await ensureAdmin();
    expect(await UserModel.exists({ email: env.ADMIN_EMAIL })).toBeNull();
  });
});
