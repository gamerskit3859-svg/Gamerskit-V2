import { createHash, randomBytes } from "node:crypto";
import type { Response } from "express";
import type { OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type {
  OAuthClientInformationFull,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidTargetError,
  InvalidTokenError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import {
  ConnectorClientModel,
  ConnectorGrantModel,
  ConnectorRequestModel,
} from "../models/Connector.js";
import { UserModel } from "../models/User.js";
import { connectorUrl, siteUrl } from "./urls.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const REQUEST_MS = 10 * MINUTE;
const CODE_MS = 5 * MINUTE;
const ACCESS_MS = 60 * MINUTE;
/** A connection left unused this long has to be allowed again. */
const REFRESH_MS = 60 * DAY;
/** How long the previous refresh token still works, if our reply got lost. */
const REFRESH_GRACE_MS = 2 * MINUTE;

export type ConnectorAccess = "full" | "view";
export const SCOPE = "shop";

const secret = () => randomBytes(32).toString("base64url");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/**
 * Sign-in codes may only ever be sent to Claude itself, or to a program on the
 * admin's own computer (Claude Code). Any other app is turned away here, so a
 * stranger's site cannot pose as Claude and collect a code.
 */
const CLAUDE_CALLBACKS = new Set([
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
]);
export function isAllowedRedirect(uri: string): boolean {
  if (CLAUDE_CALLBACKS.has(uri)) return true;
  try {
    const url = new URL(uri);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

const clientsStore: OAuthRegisteredClientsStore = {
  async getClient(clientId) {
    const client = await ConnectorClientModel.findOne({ clientId: String(clientId) }).lean();
    return client?.info as OAuthClientInformationFull | undefined;
  },
  async registerClient(client) {
    const info = client as OAuthClientInformationFull;
    if (info.redirect_uris.length === 0 || !info.redirect_uris.every((u) => isAllowedRedirect(String(u)))) {
      throw new InvalidClientMetadataError("Only Claude can connect to this shop.");
    }
    await ConnectorClientModel.create({
      clientId: info.client_id,
      name: String(info.client_name ?? "Claude").slice(0, 80),
      info,
      expireAt: new Date(Date.now() + DAY),
    });
    return info;
  },
};

function newTokens() {
  const access = `gkc_${secret()}`;
  const refresh = `gkr_${secret()}`;
  const now = Date.now();
  const tokens: OAuthTokens = {
    access_token: access,
    token_type: "bearer",
    expires_in: ACCESS_MS / 1000,
    refresh_token: refresh,
    scope: SCOPE,
  };
  return {
    tokens,
    stored: {
      accessHash: hash(access),
      accessExpiresAt: new Date(now + ACCESS_MS),
      refreshHash: hash(refresh),
      expireAt: new Date(now + REFRESH_MS),
    },
  };
}

function checkResource(resource?: URL) {
  if (resource && resource.href.replace(/\/$/, "") !== connectorUrl()) {
    throw new InvalidTargetError("That address is not this shop's connector.");
  }
}

const findCode = (clientId: string, code: string) => ({
  clientId,
  codeHash: hash(code),
  expireAt: { $gt: new Date() },
});

export const connectorProvider: OAuthServerProvider = {
  clientsStore,

  /** Claude sent the admin here: show them the shop's own "Allow Claude?" page. */
  async authorize(client, params, res: Response) {
    checkResource(params.resource);
    const request = secret();
    await ConnectorRequestModel.create({
      requestHash: hash(request),
      clientId: client.client_id,
      clientName: String(client.client_name ?? "Claude").slice(0, 80),
      redirectUri: params.redirectUri,
      state: params.state,
      codeChallenge: params.codeChallenge,
      expireAt: new Date(Date.now() + REQUEST_MS),
    });
    res.redirect(302, `${siteUrl()}/connect?request=${request}`);
  },

  async challengeForAuthorizationCode(client, code) {
    const found = await ConnectorRequestModel.findOne(findCode(client.client_id, code)).lean();
    if (!found) throw new InvalidGrantError("This sign-in has expired. Please connect again.");
    return found.codeChallenge as string;
  },

  async exchangeAuthorizationCode(client, code, _verifier, redirectUri, resource) {
    checkResource(resource);
    // Taken out as it is read: a code works once.
    const found = await ConnectorRequestModel.findOneAndDelete(
      findCode(client.client_id, code),
    ).lean();
    if (!found || (redirectUri !== undefined && redirectUri !== found.redirectUri)) {
      throw new InvalidGrantError("This sign-in has expired. Please connect again.");
    }
    const { tokens, stored } = newTokens();
    await ConnectorGrantModel.create({
      ...stored,
      clientId: client.client_id,
      clientName: found.clientName,
      adminId: found.adminId,
      access: found.access,
    });
    await ConnectorClientModel.updateOne(
      { clientId: client.client_id },
      { $unset: { expireAt: 1 } },
    );
    return tokens;
  },

  async exchangeRefreshToken(client, refreshToken, _scopes, resource) {
    checkResource(resource);
    const given = hash(refreshToken);
    const { tokens, stored } = newTokens();
    const now = new Date();
    const own = { clientId: client.client_id, expireAt: { $gt: now } };
    const renewed =
      (await ConnectorGrantModel.findOneAndUpdate(
        { ...own, refreshHash: given },
        { $set: { ...stored, previousRefreshHash: given, refreshedAt: now } },
      )) ??
      (await ConnectorGrantModel.findOneAndUpdate(
        {
          ...own,
          previousRefreshHash: given,
          refreshedAt: { $gt: new Date(now.getTime() - REFRESH_GRACE_MS) },
        },
        { $set: stored },
      ));
    if (!renewed) {
      // An old token turning up late may be a stolen copy: end the connection.
      await ConnectorGrantModel.deleteOne({
        clientId: client.client_id,
        previousRefreshHash: given,
      });
      throw new InvalidGrantError("This connection has ended. Please connect again.");
    }
    return tokens;
  },

  async verifyAccessToken(token): Promise<AuthInfo> {
    const grant = await ConnectorGrantModel.findOne({ accessHash: hash(token) }).lean();
    if (!grant || new Date(grant.accessExpiresAt).getTime() <= Date.now()) {
      throw new InvalidTokenError("Please connect again.");
    }
    // Checked every time, so taking away someone's admin role ends their access.
    const admin = await UserModel.findById(grant.adminId).select("email name role").lean();
    if (admin?.role !== "admin") {
      await ConnectorGrantModel.deleteOne({ _id: grant._id });
      throw new InvalidTokenError("Please connect again.");
    }
    await ConnectorGrantModel.updateOne(
      { _id: grant._id },
      { $set: { lastUsedAt: new Date() } },
    );
    return {
      token,
      clientId: grant.clientId,
      scopes: [SCOPE],
      expiresAt: Math.floor(new Date(grant.accessExpiresAt).getTime() / 1000),
      extra: {
        grantId: String(grant._id),
        access: grant.access,
        adminId: String(admin._id),
        adminEmail: admin.email,
        adminName: admin.name || admin.email,
      },
    };
  },

  async revokeToken(client, { token }) {
    await ConnectorGrantModel.deleteOne({
      clientId: client.client_id,
      $or: [{ accessHash: hash(token) }, { refreshHash: hash(token) }],
    });
  },
};

const openRequest = (request: string) => ({
  requestHash: hash(request),
  codeHash: null,
  expireAt: { $gt: new Date() },
});

/** What the "Allow Claude?" page shows. */
export async function readRequest(request: string) {
  const found = await ConnectorRequestModel.findOne(openRequest(request)).lean();
  if (!found) return null;
  const host = new URL(found.redirectUri).hostname;
  return {
    clientName: found.clientName as string,
    sendsTo: host,
    thisComputer: host === "localhost" || host === "127.0.0.1" || host === "[::1]",
  };
}

function backToClaude(redirectUri: string, params: Record<string, string | undefined>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  return url.href;
}

export async function allowRequest(request: string, adminId: string, access: ConnectorAccess) {
  const code = secret();
  const found = await ConnectorRequestModel.findOneAndUpdate(openRequest(request), {
    $set: { codeHash: hash(code), adminId, access, expireAt: new Date(Date.now() + CODE_MS) },
  }).lean();
  return found ? backToClaude(found.redirectUri, { code, state: found.state }) : null;
}

export async function denyRequest(request: string) {
  const found = await ConnectorRequestModel.findOneAndDelete(openRequest(request)).lean();
  return found
    ? backToClaude(found.redirectUri, { error: "access_denied", state: found.state })
    : null;
}
