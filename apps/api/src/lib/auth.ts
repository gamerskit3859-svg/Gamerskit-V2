import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import mongoose from "mongoose";
import { env, EXAMPLE_VALUES } from "../env.js";
import { UserModel } from "../models/User.js";

export type JwtPayload = {
  sub: string;
  email: string;
  role: "customer" | "staff" | "admin";
};

const AUTH_COOKIE = "gk_session";

/** Other scripts' cookies may hold a bare "%", which must not fail the request. */
function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseCookies(header = ""): Record<string, string> {
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        if (index === -1) return [part, ""];
        return [decode(part.slice(0, index)), decode(part.slice(index + 1))];
      }),
  );
}

export function setAuthCookie(res: Response, token: string): void {
  const isProduction = env.NODE_ENV === "production";
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookie(res: Response): void {
  const isProduction = env.NODE_ENV === "production";
  res.clearCookie(AUTH_COOKIE, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
  });
}

function tokenFromRequest(req: Request): string | null {
  const cookies = parseCookies(req.header("cookie") ?? "");
  if (cookies[AUTH_COOKIE]) return cookies[AUTH_COOKIE];
  const header = req.header("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
}

export function authPayloadFromRequest(req: Request): JwtPayload | null {
  const token = tokenFromRequest(req);
  return token ? verifyToken(token) : null;
}

export function signToken(p: JwtPayload): string {
  return jwt.sign(p, env.JWT_SECRET, { expiresIn: "30d" });
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    return jwt.verify(token, env.JWT_SECRET) as JwtPayload;
  } catch {
    return null;
  }
}

export async function hashPassword(p: string): Promise<string> {
  return bcrypt.hash(p, 10);
}

export async function comparePassword(p: string, hash: string): Promise<boolean> {
  return bcrypt.compare(p, hash);
}

declare module "express-serve-static-core" {
  interface Request {
    user?: JwtPayload;
  }
}

export function authRequired(req: Request, res: Response, next: NextFunction): void {
  const token = tokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: "missing token" });
    return;
  }
  const payload = authPayloadFromRequest(req);
  if (!payload) {
    res.status(401).json({ error: "invalid token" });
    return;
  }
  req.user = payload;
  next();
}

type Role = JwtPayload["role"];

/**
 * The signed-in person when they have one of these roles. Their role is read
 * from the database each time: a session lasts 30 days, and someone taken off
 * the staff must lose the dashboard at once, not when it runs out.
 */
export async function userWithRole(req: Request, roles: Role[]): Promise<JwtPayload | null> {
  const payload = authPayloadFromRequest(req);
  if (!payload || !mongoose.isValidObjectId(payload.sub)) return null;
  const user = await UserModel.findById(payload.sub)
    .select("email role")
    .lean<{ email: string; role: Role }>();
  return user && roles.includes(user.role)
    ? { sub: payload.sub, email: user.email, role: user.role }
    : null;
}

function requireRole(roles: Role[]): RequestHandler {
  return (req, res, next) =>
    authRequired(req, res, async () => {
      try {
        const user = await userWithRole(req, roles);
        if (!user) {
          res.status(403).json({ error: "admin only" });
          return;
        }
        req.user = user;
        next();
      } catch (err) {
        next(err);
      }
    });
}

/** The owner and staff. */
export const adminRequired = requireRole(["admin", "staff"]);
/** The owner alone. */
export const adminOnlyRequired = requireRole(["admin"]);

/**
 * Bootstrap admin user on first start using ADMIN_EMAIL / ADMIN_PASSWORD env vars.
 * Only when there is no admin at all: once an admin has changed their email
 * on the profile page, recreating ADMIN_EMAIL with the default password on the
 * next restart would open a second, well-known way in.
 */
export async function ensureAdmin(): Promise<void> {
  const existing = await UserModel.exists({
    $or: [{ email: env.ADMIN_EMAIL }, { role: "admin" }],
  });
  if (existing) return;
  if (env.NODE_ENV === "production" && EXAMPLE_VALUES.includes(env.ADMIN_PASSWORD)) {
    console.error("[auth] No admin created: set ADMIN_PASSWORD to something of your own first.");
    return;
  }
  const passwordHash = await hashPassword(env.ADMIN_PASSWORD);
  await UserModel.create({
    email: env.ADMIN_EMAIL,
    passwordHash,
    name: "Admin",
    role: "admin",
  });
  if (env.NODE_ENV !== "production") {
    console.info(`[auth] bootstrap admin created: ${env.ADMIN_EMAIL}`);
  }
}
