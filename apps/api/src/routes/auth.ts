import { Router } from "express";
import { z } from "zod";
import { UserModel } from "../models/User.js";
import { OrderModel } from "../models/Order.js";
import { PUBLIC_ORDER_FIELDS, toPublicOrder } from "../lib/public-order.js";
import {
  authRequired,
  clearAuthCookie,
  comparePassword,
  hashPassword,
  setAuthCookie,
  signToken,
} from "../lib/auth.js";

const router = Router();

const credSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().optional(),
  phone: z.string().optional(),
});

const oauthSchema = z.object({
  email: z.string().email(),
  name: z.string(),
  avatar: z.string().optional(),
  provider: z.enum(["google", "facebook"]),
  providerId: z.string(),
});

async function signInGoogleUser(profile: {
  email: string;
  name: string;
  avatar?: string;
  providerId: string;
}) {
  let user = await UserModel.findOne({ googleId: profile.providerId });

  if (!user) {
    user = await UserModel.findOne({ email: profile.email });
    if (user) {
      user.googleId = profile.providerId;
      if (!user.avatar) user.avatar = profile.avatar ?? "";
      await user.save();
    } else {
      user = await UserModel.create({
        email: profile.email,
        name: profile.name,
        avatar: profile.avatar ?? "",
        googleId: profile.providerId,
        role: "customer",
      });
    }
  }

  return user;
}

router.post("/register", async (req, res) => {
  const parsed = credSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const exists = await UserModel.findOne({ email: parsed.data.email });
  if (exists) {
    res.status(409).json({ error: "email already in use" });
    return;
  }
  const passwordHash = await hashPassword(parsed.data.password);
  const user = await UserModel.create({
    email: parsed.data.email,
    passwordHash,
    role: "customer",
    name: parsed.data.name ?? "",
    phone: parsed.data.phone ?? "",
  });
  const token = signToken({ sub: String(user._id), email: user.email, role: user.role });
  setAuthCookie(res, token);
  res.status(201).json({
    token,
    user: { id: user._id, email: user.email, role: user.role, name: user.name },
  });
});

router.post("/login", async (req, res) => {
  const parsed = credSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const user = await UserModel.findOne({ email: parsed.data.email });
  if (!user || !user.passwordHash || !(await comparePassword(parsed.data.password, user.passwordHash))) {
    res.status(401).json({ error: "invalid credentials" });
    return;
  }
  const token = signToken({ sub: String(user._id), email: user.email, role: user.role });
  setAuthCookie(res, token);
  res.json({
    token,
    user: { id: user._id, email: user.email, role: user.role, name: user.name },
  });
});

// OAuth endpoints
router.post("/oauth/google", async (req, res) => {
  const parsed = oauthSchema.safeParse({ ...req.body, provider: "google" });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const user = await signInGoogleUser({
    email: parsed.data.email,
    name: parsed.data.name,
    avatar: parsed.data.avatar,
    providerId: parsed.data.providerId,
  });

  const token = signToken({ sub: String(user._id), email: user.email, role: user.role });
  setAuthCookie(res, token);
  res.json({
    token,
    user: { id: user._id, email: user.email, role: user.role, name: user.name },
  });
});

router.post("/oauth/facebook", async (req, res) => {
  const parsed = oauthSchema.safeParse({ ...req.body, provider: "facebook" });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  let user = await UserModel.findOne({ facebookId: parsed.data.providerId });
  
  if (!user) {
    // Try to find by email
    user = await UserModel.findOne({ email: parsed.data.email });
    if (user) {
      // Link Facebook account to existing user
      user.facebookId = parsed.data.providerId;
      if (!user.avatar) user.avatar = parsed.data.avatar ?? "";
      await user.save();
    } else {
      // Create new user
      user = await UserModel.create({
        email: parsed.data.email,
        name: parsed.data.name,
        avatar: parsed.data.avatar ?? "",
        facebookId: parsed.data.providerId,
        role: "customer",
      });
    }
  }

  const token = signToken({ sub: String(user._id), email: user.email, role: user.role });
  setAuthCookie(res, token);
  res.json({
    token,
    user: { id: user._id, email: user.email, role: user.role, name: user.name },
  });
});

router.post("/logout", (_req, res) => {
  clearAuthCookie(res);
  res.status(204).end();
});

router.get("/me", authRequired, async (req, res) => {
  const user = await UserModel.findById(req.user?.sub).lean();
  if (!user) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({
    user: {
      id: user._id,
      email: user.email,
      role: user.role,
      name: user.name,
      phone: user.phone,
      avatar: user.avatar,
      hasPassword: Boolean(user.passwordHash),
    },
  });
});

const profileSchema = z.object({
  name: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(20).optional(),
  email: z.string().trim().email().optional(),
  currentPassword: z.string().optional(),
});

const passwordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8, "Use at least 8 characters.").max(128),
});

function publicUser(user: {
  _id: unknown;
  email: string;
  role: string;
  name?: string;
  phone?: string;
  avatar?: string;
  passwordHash?: string;
}) {
  return {
    id: user._id,
    email: user.email,
    role: user.role,
    name: user.name,
    phone: user.phone,
    avatar: user.avatar,
    hasPassword: Boolean(user.passwordHash),
  };
}

/**
 * Edit your own name, phone and email. A new email needs the current password
 * (when the account has one), and gets a fresh session: the token carries the
 * email, and order history records who made a change by it.
 */
router.patch("/me", authRequired, async (req, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid details." });
    return;
  }
  const user = await UserModel.findById(req.user?.sub);
  if (!user) {
    res.status(404).json({ error: "not found" });
    return;
  }

  const { name, phone, email, currentPassword } = parsed.data;
  const emailChanged = email !== undefined && email !== user.email;

  if (emailChanged) {
    if (
      user.passwordHash &&
      !(currentPassword && (await comparePassword(currentPassword, user.passwordHash)))
    ) {
      res.status(400).json({ error: "Your current password is incorrect." });
      return;
    }
    if (await UserModel.exists({ email, _id: { $ne: user._id } })) {
      res.status(409).json({ error: "Another account already uses that email." });
      return;
    }
    user.email = email;
  }
  if (name !== undefined) user.name = name;
  if (phone !== undefined) user.phone = phone;
  await user.save();

  const token = signToken({ sub: String(user._id), email: user.email, role: user.role });
  if (emailChanged) setAuthCookie(res, token);
  res.json({ token, user: publicUser(user) });
});

/**
 * Change your own password. The current one is required, except for an
 * account that signed up with Google or Facebook and has none yet.
 */
router.post("/me/password", authRequired, async (req, res) => {
  const parsed = passwordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid password." });
    return;
  }
  const user = await UserModel.findById(req.user?.sub);
  if (!user) {
    res.status(404).json({ error: "not found" });
    return;
  }

  const { currentPassword, newPassword } = parsed.data;
  if (user.passwordHash) {
    if (!currentPassword || !(await comparePassword(currentPassword, user.passwordHash))) {
      res.status(400).json({ error: "Your current password is incorrect." });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: "The new password must be different." });
      return;
    }
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();
  res.json({ user: publicUser(user) });
});

router.get("/orders", authRequired, async (req, res) => {
  const user = await UserModel.findById(req.user?.sub).lean();
  if (!user) {
    res.status(404).json({ error: "not found" });
    return;
  }
  // Match on userId first (orders placed while signed in are linked directly),
  // then fall back to email/phone for guest orders that share contact details.
  const filter: Record<string, unknown> = {
    $or: [
      { userId: user._id },
      { "customer.email": user.email },
      ...(user.phone ? [{ "customer.phone": user.phone }] : []),
    ],
  };
  // Neither the phone nor the email on an account is verified, so these get the
  // same privacy as public tracking.
  const orders = await OrderModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(50)
    .select(PUBLIC_ORDER_FIELDS)
    .lean();
  res.json({ items: orders.map(toPublicOrder) });
});

export default router;
