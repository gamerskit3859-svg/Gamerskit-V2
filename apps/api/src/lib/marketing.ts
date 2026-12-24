import { env } from "../env.js";
import { MarketingModel } from "../models/Marketing.js";
import { unlock } from "./secret-box.js";

/** The two that also take events from our server, not only from the browser. */
export type ServerPlatform = "facebook" | "tiktok";
export type LastSent = { at: Date; ok: boolean; message?: string };
export type Pixel = { pixelId: string; token: string; lastSent: LastSent | null };
export type PixelAccount = { isOn: boolean; pixels: Pixel[] };
export type Marketing = {
  facebook: PixelAccount;
  google: { isOn: boolean; adsId: string; purchaseLabel: string; analyticsId: string };
  tiktok: PixelAccount;
};

const KEY = "global";
const FRESH_MS = 30_000;
let cached: { at: number; value: Marketing } | null = null;
/** Per pixel, as "platform.pixelId". */
const noted = new Map<string, { at: number; ok: boolean }>();

type SavedPixels = {
  isOn?: boolean;
  pixelIds?: string[];
  tokens?: Record<string, string>;
  sent?: Record<string, LastSent>;
};
type Saved = {
  facebook?: SavedPixels;
  google?: Partial<Marketing["google"]>;
  tiktok?: SavedPixels;
};

function pixelsOf(saved: SavedPixels | undefined): Pixel[] {
  return (saved?.pixelIds ?? []).map((pixelId) => ({
    pixelId,
    token: unlock(saved?.tokens?.[pixelId]),
    lastSent: saved?.sent?.[pixelId] ?? null,
  }));
}

/** Straight from the database, for the admin page. */
export async function readMarketing(): Promise<Marketing> {
  const saved = (await MarketingModel.findOne({ key: KEY }).lean()) as Saved | null;
  const { facebook, google, tiktok } = saved ?? {};
  // Until the page is saved once, the pixel the server was set up with.
  const facebookPixels = pixelsOf(
    facebook?.pixelIds
      ? facebook
      : { ...facebook, pixelIds: env.FB_PIXEL_ID ? [env.FB_PIXEL_ID] : [] },
  ).map((pixel) => ({
    ...pixel,
    // The server's token belongs to the server's pixel, not to another one.
    token: pixel.token || (pixel.pixelId === env.FB_PIXEL_ID ? env.FB_CAPI_TOKEN : ""),
  }));
  const value: Marketing = {
    facebook: { isOn: facebook?.isOn ?? facebookPixels.length > 0, pixels: facebookPixels },
    google: {
      isOn: google?.isOn ?? false,
      adsId: google?.adsId ?? "",
      purchaseLabel: google?.purchaseLabel ?? "",
      analyticsId: google?.analyticsId ?? "",
    },
    tiktok: { isOn: tiktok?.isOn ?? false, pixels: pixelsOf(tiktok) },
  };
  cached = { at: Date.now(), value };
  return value;
}

/** For shop traffic: at most half a minute old. */
export async function getMarketing(): Promise<Marketing> {
  if (cached && Date.now() - cached.at < FRESH_MS) return cached.value;
  return readMarketing();
}

export async function saveMarketing(
  platform: keyof Marketing,
  set: Record<string, unknown>,
  unset: string[] = [],
): Promise<Marketing> {
  const under = (field: string) => `${platform}.${field}`;
  await MarketingModel.updateOne(
    { key: KEY },
    {
      $set: Object.fromEntries(Object.entries(set).map(([field, value]) => [under(field), value])),
      ...(unset.length
        ? { $unset: Object.fromEntries(unset.map((field) => [under(field), 1])) }
        : {}),
    },
    { upsert: true },
  );
  noted.clear();
  return readMarketing();
}

/** Remember how the last server event went, at most once a minute while nothing changes. */
export async function noteSent(
  platform: ServerPlatform,
  pixelId: string,
  { ok, message }: { ok: boolean; message?: string },
) {
  const key = `${platform}.${pixelId}`;
  const last = noted.get(key);
  if (last && last.ok === ok && Date.now() - last.at < 60_000) return;
  noted.set(key, { at: Date.now(), ok });
  await MarketingModel.updateOne(
    { key: KEY },
    { $set: { [`${platform}.sent.${pixelId}`]: { at: new Date(), ok, message } } },
    { upsert: true },
  ).catch((err: unknown) => console.error(`[${platform}] result not saved:`, err));
}

/** Only for tests, which empty the database between runs. */
export function forgetMarketing() {
  cached = null;
  noted.clear();
}
