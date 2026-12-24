import { env } from "../env.js";

/** Everything the connector serves sits under here. */
export const CONNECTOR_MOUNT = "/api/connector";

const trim = (url: string) => url.trim().replace(/\/+$/, "");
const isProduction = () => env.NODE_ENV === "production";

/** Where people open the shop: the "Allow Claude?" page lives there. */
export function siteUrl(): string {
  return trim(
    env.CONNECTOR_SITE_URL ||
      (isProduction() ? "https://gamerskitbd.com" : "http://localhost:3000"),
  );
}

/** Where this API answers from outside. On the live site both are one address. */
export function publicApiUrl(): string {
  return trim(
    env.CONNECTOR_API_URL || (isProduction() ? siteUrl() : `http://localhost:${env.PORT}`),
  );
}

export const issuerUrl = () => `${publicApiUrl()}${CONNECTOR_MOUNT}`;
/** What an admin pastes into Claude. Sign-in only works if it matches exactly. */
export const connectorUrl = () => `${issuerUrl()}/mcp`;
export const resourceMetadataUrl = () =>
  `${issuerUrl()}/.well-known/oauth-protected-resource`;
