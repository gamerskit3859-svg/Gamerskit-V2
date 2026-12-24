import mongoose, { Schema } from "mongoose";

/** Where the offer banner sits on the home page. */
export const OFFER_POSITIONS = [
  "after-categories",
  "after-featured",
  "after-tiles",
  "after-new-arrivals",
  "after-best-sellers",
] as const;

/** How often one visitor sees the popup. */
export const POPUP_FREQUENCIES = ["always", "visit", "day", "week"] as const;

// The offer banners. Still stored as `shopBanners`, their name from when only
// the Shop page showed them.
const BannerSchema = new Schema(
  {
    imageUrl: { type: String, default: "" },
    publicId: { type: String, default: "" },
    // A taller picture for phones, where a wide one gets too small to read.
    mobileImageUrl: { type: String, default: "" },
    mobilePublicId: { type: String, default: "" },
    title: { type: String, default: "" },
    link: { type: String, default: "" },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

// A "get in touch" destination shown in the storefront contact widget. The
// admin types a bare handle (a phone number, a username) and the public
// endpoint turns it into an href, so nobody has to hand-write wa.me URLs.
const ContactChannelSchema = new Schema(
  {
    // Drives the icon and colour, and how value becomes a link.
    type: {
      type: String,
      enum: [
        "whatsapp",
        "messenger",
        "telegram",
        "instagram",
        "phone",
        "email",
        "custom",
      ],
      default: "custom",
    },
    label: { type: String, default: "" },
    description: { type: String, default: "" },
    value: { type: String, default: "" },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const PopupSchema = new Schema(
  {
    isActive: { type: Boolean, default: false },
    imageUrl: { type: String, default: "" },
    publicId: { type: String, default: "" },
    title: { type: String, default: "" },
    link: { type: String, default: "" },
    delaySeconds: { type: Number, default: 3 },
    frequency: { type: String, enum: POPUP_FREQUENCIES, default: "day" },
  },
  { _id: false },
);

const SiteSettingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    shopBanners: { type: [BannerSchema], default: [] },
    offerPosition: {
      type: String,
      enum: OFFER_POSITIONS,
      default: "after-featured",
    },
    popup: { type: PopupSchema, default: () => ({}) },
    contactChannels: { type: [ContactChannelSchema], default: [] },
    // When Steadfast last pushed a parcel update to us.
    steadfastMessageAt: { type: Date },
  },
  { timestamps: true },
);

SiteSettingsSchema.index({ "shopBanners.isActive": 1, "shopBanners.order": 1 });
SiteSettingsSchema.index({
  "contactChannels.isActive": 1,
  "contactChannels.order": 1,
});

export const SiteSettingsModel =
  mongoose.models.SiteSettings ??
  mongoose.model("SiteSettings", SiteSettingsSchema);
