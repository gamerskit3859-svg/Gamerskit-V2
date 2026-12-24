/** Something a shopper did, before it is put into any ad company's words. */
export type ShopEvent = {
  /** Meta's name for it: ViewContent, AddToCart, Purchase… */
  name: string;
  /** The browser sends the same id, so the two are counted once. */
  id: string;
  /** False for orders the admin types in. */
  fromWebsite: boolean;
  url?: string;
  user: {
    email?: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
    city?: string;
    externalId?: string;
    ip?: string;
    userAgent?: string;
    // The ad companies' own cookies and click ids.
    fbp?: string;
    fbc?: string;
    ttp?: string;
    ttclid?: string;
  };
  content?: {
    value?: number;
    currency?: string;
    ids?: string[];
    name?: string;
    category?: string;
    items?: Array<{ id: string; quantity: number; price?: number; name?: string }>;
    orderId?: string;
  };
};

export type SendResult = { ok: boolean; message?: string };
export type Sender = (
  account: { pixelId: string; token: string },
  event: ShopEvent,
  testCode?: string,
) => Promise<SendResult | null>;

/** One request to an ad company. What it answers, with the token kept out. */
export async function post(
  label: string,
  url: string,
  token: string,
  body: unknown,
  read: (answer: Record<string, unknown>, ok: boolean) => SendResult,
  headers: Record<string, string> = {},
): Promise<SendResult> {
  let result: SendResult;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const answer = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    result = read(answer, res.ok);
  } catch {
    result = { ok: false, message: "No answer. Try again in a minute." };
  }
  if (!result.ok) {
    // Meta repeats a wrong token back inside its error text.
    const message = (result.message || "Refused without a reason.")
      .replaceAll(token, "…")
      .slice(0, 300);
    console.error(`[${label}] event refused:`, message);
    return { ok: false, message };
  }
  return result;
}
