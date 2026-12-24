import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { env } from "../env.js";

/**
 * Locks access tokens before they go into the database, so a copy of the
 * database alone does not give them away. The key comes from JWT_SECRET:
 * changing that means pasting the tokens in again.
 */
const key = () => Buffer.from(hkdfSync("sha256", env.JWT_SECRET, "", "marketing-tokens", 32));

export function lock(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

/** The secret, or "" when it cannot be opened with today's key. */
export function unlock(locked: string | null | undefined): string {
  if (!locked) return "";
  try {
    const raw = Buffer.from(locked, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}
