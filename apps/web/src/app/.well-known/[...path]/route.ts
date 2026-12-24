import { API_BASE } from "@/lib/api";

/**
 * Claude looks for the shop's sign-in details at the top of the domain, which
 * this app answers. The API has them, so pass exactly those two on.
 */
const PASSED_ON = [
  "oauth-authorization-server/api/connector",
  "oauth-protected-resource/api/connector/mcp",
];

export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join("/");
  if (!PASSED_ON.includes(path)) return new Response("Not found", { status: 404 });
  try {
    const res = await fetch(`${API_BASE}/.well-known/${path}`, { cache: "no-store" });
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  } catch {
    return Response.json({ error: "Temporarily unavailable." }, { status: 502 });
  }
}
