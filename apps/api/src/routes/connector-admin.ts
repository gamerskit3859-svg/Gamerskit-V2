import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { adminOnlyRequired } from "../lib/auth.js";
import { setPrivateNoStore } from "../lib/http.js";
import { ConnectorActionModel, ConnectorGrantModel } from "../models/Connector.js";
import { UserModel } from "../models/User.js";
import { allowRequest, denyRequest, readRequest } from "../connector/oauth.js";
import { connectorUrl } from "../connector/urls.js";

/** The admin's side of the connector: say yes, see what is connected, end it. */
const router = Router();
router.use(adminOnlyRequired);
router.use((req, res, next) => {
  setPrivateNoStore(res);
  // A form on another site can post here with the admin's cookie, but it cannot
  // send JSON without permission. So nobody else can press Allow for them.
  if (req.method === "POST" && !req.is("application/json")) {
    res.status(415).json({ error: "JSON only" });
    return;
  }
  next();
});

const EXPIRED = "This request has expired. Go back to Claude and connect again.";

router.get("/", async (_req, res) => {
  const [grants, actions] = await Promise.all([
    ConnectorGrantModel.find({ expireAt: { $gt: new Date() } })
      .select("clientName adminId access createdAt lastUsedAt")
      .sort({ createdAt: -1 })
      .lean(),
    ConnectorActionModel.find()
      .sort({ at: -1 })
      .limit(50)
      .select("at adminEmail summary ok")
      .lean(),
  ]);
  const admins = await UserModel.find({ _id: { $in: grants.map((grant) => grant.adminId) } })
    .select("email")
    .lean();
  const emailOf = new Map(admins.map((admin) => [String(admin._id), admin.email]));
  res.json({
    address: connectorUrl(),
    connections: grants.map((grant) => ({
      _id: String(grant._id),
      name: grant.clientName || "Claude",
      adminEmail: emailOf.get(String(grant.adminId)) ?? "",
      access: grant.access,
      connectedAt: grant.createdAt,
      lastUsedAt: grant.lastUsedAt ?? null,
    })),
    actions,
  });
});

router.get("/requests/:request", async (req, res) => {
  const found = await readRequest(req.params.request);
  if (!found) {
    res.status(404).json({ error: EXPIRED });
    return;
  }
  res.json(found);
});

const allowSchema = z.object({ access: z.enum(["full", "view"]) });

router.post("/requests/:request/allow", async (req, res) => {
  const parsed = allowSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose what Claude may do." });
    return;
  }
  const redirectTo = await allowRequest(req.params.request, req.user!.sub, parsed.data.access);
  if (!redirectTo) {
    res.status(404).json({ error: EXPIRED });
    return;
  }
  res.json({ redirectTo });
});

router.post("/requests/:request/deny", async (req, res) => {
  const redirectTo = await denyRequest(req.params.request);
  if (!redirectTo) {
    res.status(404).json({ error: EXPIRED });
    return;
  }
  res.json({ redirectTo });
});

router.delete("/connections/:id", async (req, res) => {
  if (mongoose.isValidObjectId(req.params.id)) {
    await ConnectorGrantModel.deleteOne({ _id: req.params.id });
  }
  res.json({ ok: true });
});

export default router;
