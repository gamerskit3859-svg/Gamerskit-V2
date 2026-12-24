import { connectDb } from "../db.js";
import { ensureAdmin } from "./auth.js";
import { fillMissingCosts } from "./costs.js";

/** What has to be in place before the first request is answered. */
export async function prepareShop(): Promise<void> {
  await connectDb();
  await ensureAdmin();
  // Before any buying price can change, note it on the orders it applied to.
  await fillMissingCosts().catch((err) => console.error("[costs] Not filled in:", err));
}
