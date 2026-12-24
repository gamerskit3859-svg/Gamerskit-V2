import { Router } from "express";
import { z } from "zod";
import { adminOnlyRequired } from "../lib/auth.js";
import { firstIp, newEventId } from "../lib/fb.js";
import { setPrivateNoStore } from "../lib/http.js";
import {
  noteSent,
  readMarketing,
  saveMarketing,
  type Marketing,
  type PixelAccount,
} from "../lib/marketing.js";
import { lock } from "../lib/secret-box.js";
import { SENDERS } from "../lib/shop-events.js";

/** Admin → Marketing: the ad accounts the shop reports to. Owner only. */
const router = Router();
router.use(adminOnlyRequired);
router.use((_req, res, next) => {
  setPrivateNoStore(res);
  next();
});

/** Tokens go in and never come out: the page only learns that there is one. */
function shown({ facebook, google, tiktok }: Marketing) {
  const account = ({ isOn, pixels }: PixelAccount) => ({
    isOn,
    pixels: pixels.map(({ token, ...rest }) => ({ ...rest, hasToken: Boolean(token) })),
  });
  return { facebook: account(facebook), google, tiktok: account(tiktok) };
}

// The ids end up in script addresses on the shop, so nothing but their own
// letters and digits gets through.
const id = (shape: RegExp, message: string) =>
  z
    .string()
    .trim()
    .refine((value) => !value || shape.test(value), { message });

const facebookId = id(/^\d{10,20}$/, "A Facebook pixel ID is only numbers, about 15 of them.");
const tiktokId = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .pipe(
    id(
      /^[A-Z0-9]{15,30}$/,
      "A TikTok pixel ID is about 20 letters and numbers, like C4A1B2C3D4E5F6G7H8I9.",
    ),
  );

const MAX_PIXELS = 5;

const accountSchema = (pixelId: typeof facebookId | typeof tiktokId) =>
  z
    .object({
      isOn: z.boolean(),
      pixels: z
        .array(
          z.object({
            pixelId,
            // Left out: keep the one saved for this pixel. null: take it away.
            token: z
              .string()
              .trim()
              .regex(
                /^[\w.|~+/=-]{20,1000}$/,
                "That does not look like an access token. Copy the whole of it.",
              )
              .nullish(),
          }),
        )
        .max(MAX_PIXELS, `At most ${MAX_PIXELS} pixels: each one slows the shop a little.`),
    })
    .superRefine(({ isOn, pixels }, ctx) => {
      const problem = (message: string) => ctx.addIssue({ code: "custom", message });
      const ids = pixels.map((pixel) => pixel.pixelId).filter(Boolean);
      if (pixels.some((pixel) => pixel.token && !pixel.pixelId)) {
        problem("Add the pixel ID the access token belongs to.");
      }
      if (new Set(ids).size < ids.length) problem("The same pixel is there twice.");
      if (isOn && ids.length === 0) problem("Add the pixel ID before turning it on.");
    });

const googleSchema = z
  .object({
    isOn: z.boolean(),
    adsId: z.string().trim(),
    purchaseLabel: z.string().trim(),
    analyticsId: z
      .string()
      .transform((value) => value.trim().toUpperCase())
      .pipe(id(/^G-[A-Z0-9]{6,15}$/, "A Google Analytics ID starts with G-, like G-AB12CD34EF.")),
  })
  .transform(({ adsId, purchaseLabel, ...rest }) => {
    // Google shows the two joined, as AW-123456789/AbCdEf, so take that as well.
    const [account = "", label] = adsId.split("/").map((part) => part.trim());
    return {
      ...rest,
      adsId: /^\d+$/.test(account) ? `AW-${account}` : account.toUpperCase(),
      purchaseLabel: label || (purchaseLabel.split("/").at(-1) ?? "").trim(),
    };
  })
  .superRefine((google, ctx) => {
    const problem = (message: string) => ctx.addIssue({ code: "custom", message });
    if (google.adsId && !/^AW-\d{6,15}$/.test(google.adsId)) {
      problem("A Google Ads ID starts with AW-, like AW-123456789.");
    }
    if (google.purchaseLabel && !/^[\w-]{5,60}$/.test(google.purchaseLabel)) {
      problem("The purchase label is the part after the / in Google Ads, like AbC-D_efG12.");
    }
    if (google.purchaseLabel && !google.adsId)
      problem("Add the Google Ads ID the label belongs to.");
    if (google.isOn && !google.adsId && !google.analyticsId) {
      problem("Add a Google Ads or Google Analytics ID before turning it on.");
    }
  });

const firstProblem = (error: z.ZodError) => error.issues[0]?.message ?? "Check what you typed.";

router.get("/", async (_req, res) => {
  res.json(shown(await readMarketing()));
});

router.put("/google", async (req, res) => {
  const parsed = googleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error) });
    return;
  }
  res.json(shown(await saveMarketing("google", parsed.data)));
});

for (const [platform, schema] of [
  ["facebook", accountSchema(facebookId)],
  ["tiktok", accountSchema(tiktokId)],
] as const) {
  router.put(`/${platform}`, async (req, res) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstProblem(parsed.error) });
      return;
    }
    const { isOn } = parsed.data;
    const pixels = parsed.data.pixels.filter((pixel) => pixel.pixelId);
    const kept = new Set(pixels.map((pixel) => pixel.pixelId));
    const before = (await readMarketing())[platform].pixels;
    const gone = before.map((pixel) => pixel.pixelId).filter((pixelId) => !kept.has(pixelId));
    const set: Record<string, unknown> = { isOn, pixelIds: [...kept] };
    const unset = gone.flatMap((pixelId) => [`tokens.${pixelId}`, `sent.${pixelId}`]);
    for (const { pixelId, token } of pixels) {
      if (token === undefined) continue;
      if (token) set[`tokens.${pixelId}`] = lock(token);
      else unset.push(`tokens.${pixelId}`);
      // How the last event went says nothing about another token.
      unset.push(`sent.${pixelId}`);
    }
    res.json(shown(await saveMarketing(platform, set, unset)));
  });

  /** One made-up event that shows on the platform's Test events page and counts for nothing. */
  router.post(`/${platform}/test`, async (req, res) => {
    const parsed = z
      .object({
        pixelId: z.string(),
        testCode: z
          .string()
          .trim()
          .regex(/^\w{4,40}$/, "Copy the test code, like TEST12345."),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstProblem(parsed.error) });
      return;
    }
    const { pixelId, testCode } = parsed.data;
    const pixel = (await readMarketing())[platform].pixels.find((one) => one.pixelId === pixelId);
    if (!pixel?.token) {
      res.status(400).json({ error: "Save the pixel ID and access token first." });
      return;
    }
    const result = await SENDERS[platform](
      pixel,
      {
        name: "ViewContent",
        id: newEventId(),
        fromWebsite: true,
        url: "https://gamerskitbd.com/",
        user: {
          email: "test@example.com",
          ip: firstIp(req.headers["x-forwarded-for"]) ?? firstIp(req.ip),
          userAgent: req.headers["user-agent"],
        },
        content: {
          value: 100,
          ids: ["test"],
          name: "Test product",
          items: [{ id: "test", name: "Test product", quantity: 1, price: 100 }],
        },
      },
      testCode,
    );
    if (result) await noteSent(platform, pixelId, result);
    res.json(result);
  });
}

export default router;
