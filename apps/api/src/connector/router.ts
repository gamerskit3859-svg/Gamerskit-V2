import { Router, type RequestHandler } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { authorizationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/authorize.js";
import { clientRegistrationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/register.js";
import { revocationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/revoke.js";
import { tokenHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/token.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { setPrivateNoStore } from "../lib/http.js";
import { connectorProvider, SCOPE } from "./oauth.js";
import { createConnectorServer, type Connection } from "./server.js";
import { CONNECTOR_MOUNT, connectorUrl, issuerUrl, resourceMetadataUrl } from "./urls.js";

/** How Claude learns where to sign in. */
const signInDetails: RequestHandler = (_req, res) => {
  const issuer = issuerUrl();
  res.json({
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    registration_endpoint: `${issuer}/register`,
    revocation_endpoint: `${issuer}/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
    scopes_supported: [SCOPE],
  });
};
const connectorDetails: RequestHandler = (_req, res) => {
  res.json({
    resource: connectorUrl(),
    resource_name: "GK Shop",
    authorization_servers: [issuerUrl()],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
  });
};

/**
 * The addresses the standard looks at first, at the top of the domain. On the
 * live site the web app has the top of the domain and passes these on here.
 */
export const wellKnownRouter = Router();
wellKnownRouter.get(`/.well-known/oauth-authorization-server${CONNECTOR_MOUNT}`, signInDetails);
wellKnownRouter.get(
  `/.well-known/oauth-protected-resource${CONNECTOR_MOUNT}/mcp`,
  connectorDetails,
);

const router = Router();
router.get("/.well-known/oauth-authorization-server", signInDetails);
router.get("/.well-known/openid-configuration", signInDetails);
router.get("/.well-known/oauth-protected-resource", connectorDetails);

router.use("/authorize", authorizationHandler({ provider: connectorProvider }));
router.use("/token", tokenHandler({ provider: connectorProvider }));
router.use("/revoke", revocationHandler({ provider: connectorProvider }));
router.use(
  "/register",
  clientRegistrationHandler({
    clientsStore: connectorProvider.clientsStore,
    // Never: an expired secret would cut off a working connection.
    clientSecretExpirySeconds: 0,
  }),
);

const signedIn: RequestHandler = (req, res, next) =>
  requireBearerAuth({
    verifier: connectorProvider,
    resourceMetadataUrl: resourceMetadataUrl(),
  })(req, res, next);

router.post("/mcp", signedIn, async (req, res) => {
  setPrivateNoStore(res);
  const server = createConnectorServer(req, req.auth!.extra as Connection);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
// Nothing is pushed to Claude and no session is kept, so only POST has a use.
router.all("/mcp", signedIn, (_req, res) => {
  res.status(405).set("Allow", "POST").json({ error: "Method not allowed" });
});

export default router;
