import type { Sender, ShopEvent } from "./ad-request.js";
import { sendToFacebook } from "./fb.js";
import { getMarketing, noteSent, type ServerPlatform } from "./marketing.js";
import { sendToTikTok } from "./tiktok.js";

export const SENDERS: Record<ServerPlatform, Sender> = {
  facebook: sendToFacebook,
  tiktok: sendToTikTok,
};

/**
 * Report an event from the server to every pixel that is on and has a token.
 * Never throws: tracking must not get in the way of an order.
 */
export async function sendShopEvent(event: ShopEvent): Promise<void> {
  try {
    const marketing = await getMarketing();
    await Promise.all(
      (["facebook", "tiktok"] as const).map(async (platform) => {
        const { isOn, pixels } = marketing[platform];
        if (!isOn) return;
        await Promise.all(
          pixels.map(async (pixel) => {
            if (!pixel.token) return;
            const result = await SENDERS[platform](pixel, event);
            if (result) await noteSent(platform, pixel.pixelId, result);
          }),
        );
      }),
    );
  } catch (err) {
    console.error("[marketing] event not sent", err);
  }
}
