import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env.js";

/**
 * The secret Steadfast must send with every update, so nobody else can mark an
 * order delivered. Worked out from JWT_SECRET, so there is nothing extra to set
 * up or store; changing JWT_SECRET changes it too.
 */
export function steadfastWebhookToken(): string {
  return (
    env.STEADFAST_WEBHOOK_TOKEN ||
    createHmac("sha256", env.JWT_SECRET).update("steadfast-webhook").digest("hex").slice(0, 40)
  );
}

export function isSteadfastToken(header: string | undefined): boolean {
  const given = /^Bearer\s+(.+)$/i.exec(header ?? "")?.[1]?.trim();
  if (!given) return false;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(given), hash(steadfastWebhookToken()));
}
