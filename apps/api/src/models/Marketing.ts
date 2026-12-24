import mongoose, { Schema } from "mongoose";

/**
 * Pixels by id: `tokens` holds each one's access token (locked), `sent` how the
 * last server event to it went.
 */
const pixels = {
  isOn: Boolean,
  pixelIds: { type: [String], default: undefined },
  tokens: Schema.Types.Mixed,
  sent: Schema.Types.Mixed,
};

/**
 * The ad accounts the shop reports to. Apart from SiteSettings because it holds
 * access tokens (locked, see lib/secret-box.ts). No defaults: a field never
 * saved falls back to the server's own settings in lib/marketing.ts.
 */
const MarketingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    facebook: pixels,
    google: { isOn: Boolean, adsId: String, purchaseLabel: String, analyticsId: String },
    tiktok: pixels,
  },
  { timestamps: true },
);

export const MarketingModel =
  mongoose.models.Marketing ?? mongoose.model("Marketing", MarketingSchema);
