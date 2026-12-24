import { API_BASE } from "@/lib/api";

/**
 * Which ad tags the shop runs. On the live server /api goes straight to the
 * API; this is for places where only the website answers.
 */
export async function GET() {
  try {
    const response = await fetch(`${API_BASE}/api/settings/tags`, { cache: "no-store" });
    return new Response(await response.text(), {
      status: response.status,
      headers: {
        "content-type": "application/json",
        "cache-control": response.ok ? "public, max-age=60" : "no-store",
      },
    });
  } catch {
    return Response.json({ error: "Not available" }, { status: 502 });
  }
}
