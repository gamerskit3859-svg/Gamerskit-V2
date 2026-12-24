import { env } from "../env.js";

export type GoogleProfile = { providerId: string; email: string; name: string; avatar?: string };

const TIMEOUT_MS = 10_000;

async function answer(response: Response): Promise<Record<string, unknown> | null> {
  return response.ok ? ((await response.json()) as Record<string, unknown>) : null;
}

/**
 * Who a Google access token belongs to, asked from Google itself, or null when
 * it is not good. Never take a name or email from the browser instead: anyone
 * could then sign in as anyone. The token also has to be made for this shop,
 * or another site's visitors could be signed in here.
 */
export async function readGoogleProfile(accessToken: string): Promise<GoogleProfile | null> {
  const token = await answer(
    await fetch("https://oauth2.googleapis.com/tokeninfo", {
      method: "POST",
      body: new URLSearchParams({ access_token: accessToken }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
  );
  if (!token?.sub || !token.email || !env.GOOGLE_CLIENT_ID) return null;
  if (token.aud !== env.GOOGLE_CLIENT_ID || String(token.email_verified) !== "true") return null;

  const person = await answer(
    await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
  );
  const email = String(token.email);
  return {
    providerId: String(token.sub),
    email,
    name: typeof person?.name === "string" ? person.name : email,
    avatar: typeof person?.picture === "string" ? person.picture : undefined,
  };
}
