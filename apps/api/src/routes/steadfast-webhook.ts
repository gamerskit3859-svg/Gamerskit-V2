import { Router } from "express";
import { applyCourierMessage } from "../lib/courier-sync.js";
import { isSteadfastToken } from "../lib/steadfast-token.js";
import { SiteSettingsModel } from "../models/SiteSettings.js";

const router = Router();

/** Steadfast calls this whenever a parcel moves. */
router.post("/", async (req, res) => {
  if (!isSteadfastToken(req.headers.authorization)) {
    res.status(401).json({ status: "error", message: "Unauthorized" });
    return;
  }
  const known = await applyCourierMessage(req.body);
  await SiteSettingsModel.updateOne(
    { key: "global" },
    { $set: { steadfastMessageAt: new Date() } },
    { upsert: true },
  );
  // An unknown parcel is still a success: an error would make Steadfast resend.
  res.json({
    status: "success",
    message: known ? "Update saved." : "No order matches this parcel.",
  });
});

export default router;
