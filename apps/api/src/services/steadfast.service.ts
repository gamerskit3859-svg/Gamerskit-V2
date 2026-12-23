import { env } from "../env.js";

export type SteadfastPrimitive = string | number | boolean | null;
export type SteadfastJson =
  | SteadfastPrimitive
  | SteadfastJson[]
  | { [key: string]: SteadfastJson };

export type SteadfastCreateOrderPayload = {
  invoice: string;
  recipient_name: string;
  recipient_phone: string;
  alternative_phone?: string;
  recipient_email?: string;
  recipient_address: string;
  cod_amount: number;
  note?: string;
  item_description?: string;
  total_lot?: number;
  delivery_type?: 0 | 1;
};

export type SteadfastOrderLike = {
  _id?: unknown;
  orderNumber?: string;
  customerName?: string;
  phone?: string;
  alternativePhone?: string;
  email?: string;
  shippingAddress?: string;
  deliveryAddress?: string;
  location?: string;
  customerAddress?: string;
  status?: string;
  /** Explicit collect-this-much, set by an admin. Null/undefined = compute it. */
  courierCodAmount?: number | null;
  dueAmount?: number;
  remaining?: number;
  total?: number;
  note?: string;
  notes?: string;
  items?: Array<{
    title?: string;
    name?: string;
    quantity?: number;
    selectedVariants?: Record<string, string> | Map<string, string> | null;
  }>;
  customer?: {
    name?: string;
    phone?: string;
    alternativePhone?: string;
    altPhone?: string;
    email?: string;
    address?: string;
    area?: string;
    thana?: string;
    district?: string;
    city?: string;
  };
};

type RequestOptions = {
  method?: "GET" | "POST";
  body?: unknown;
  query?: Record<string, unknown>;
};

/**
 * "setup": our keys are missing or refused. "network": no answer, so the
 * request may still have gone through. "rejected": Steadfast said no.
 */
export type SteadfastErrorKind = "setup" | "network" | "rejected";

export class SteadfastApiError extends Error {
  status: number;
  details: unknown;
  kind: SteadfastErrorKind;

  constructor(
    message: string,
    status: number,
    details: unknown,
    kind: SteadfastErrorKind = "rejected",
  ) {
    super(message);
    this.name = "SteadfastApiError";
    this.status = status;
    this.details = details;
    this.kind = kind;
  }
}

/** Longest we wait for Steadfast to answer one request. */
const REQUEST_TIMEOUT_MS = 20_000;

/** Steadfast's own words for a refusal, including its per-field messages. */
function refusalMessage(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const { message, errors } = data as { message?: unknown; errors?: unknown };
  const fields =
    typeof errors === "object" && errors !== null
      ? Object.values(errors).flat().filter((part) => typeof part === "string")
      : [];
  const text = [typeof message === "string" ? message : "", ...fields]
    .filter(Boolean)
    .join(" ");
  return text || null;
}

/** Steadfast wants 11 digits: +880 1711-222333 becomes 01711222333. */
export function normalizeBdPhone(value: unknown): string {
  const digits = String(value ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (digits.length === 13 && digits.startsWith("880")) return digits.slice(2);
  if (digits.length === 10 && digits.startsWith("1")) return `0${digits}`;
  return digits;
}

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function appendQuery(url: URL, query?: Record<string, unknown>): void {
  if (!query) return;
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    url.searchParams.set(key, String(value));
  });
}

function asAmount(value: unknown): number {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.max(0, amount) : 0;
}

/**
 * How much the courier should collect on delivery.
 *
 * An explicit admin-set amount always wins. Otherwise an exchange collects
 * nothing — the customer already paid for the original parcel — and every other
 * order falls back to what is still owed on it.
 */
export function resolveCodAmount(order: SteadfastOrderLike): number {
  if (order.courierCodAmount !== null && order.courierCodAmount !== undefined) {
    return asAmount(order.courierCodAmount);
  }
  if (order.status === "exchange") return 0;
  return asAmount(order.dueAmount ?? order.remaining ?? order.total);
}

function compact(parts: Array<string | undefined | null>): string {
  return parts
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .join(", ");
}

/**
 * What is in the parcel, e.g. "2 x France Jersey (Size: M)". A size written as
 * "M= Chest 38, Length 27" is cut to "M": the courier needs the label only.
 */
export function describeItems(items: SteadfastOrderLike["items"]): string {
  return (items ?? [])
    .map((item) => {
      const title = String(item.title || item.name || "").trim();
      if (!title) return "";
      const chosen = item.selectedVariants;
      const options = Object.entries(
        chosen instanceof Map ? Object.fromEntries(chosen) : (chosen ?? {}),
      )
        .map(([name, value]) => {
          const label = String(value).split("=")[0].trim() || String(value).trim();
          return `${name.replace(/[:\s]+$/, "")}: ${label}`;
        })
        .join(", ");
      return `${item.quantity ?? 1} x ${title}${options ? ` (${options})` : ""}`;
    })
    .filter(Boolean)
    .join("; ");
}

export function mapGamersKitOrderToSteadfast(
  order: SteadfastOrderLike,
): SteadfastCreateOrderPayload {
  const customer = order.customer ?? {};
  const invoice = order.orderNumber || String(order._id ?? "");
  const address =
    order.shippingAddress ||
    order.deliveryAddress ||
    order.customerAddress ||
    order.location ||
    compact([
      customer.address,
      customer.area,
      customer.thana,
      customer.district,
      customer.city,
    ]);

  return {
    invoice,
    recipient_name: order.customerName || customer.name || "GamersKit Customer",
    recipient_phone: normalizeBdPhone(order.phone || customer.phone),
    alternative_phone:
      normalizeBdPhone(
        order.alternativePhone || customer.alternativePhone || customer.altPhone,
      ) || undefined,
    recipient_email: order.email || customer.email || undefined,
    recipient_address: address || "Address not provided",
    cod_amount: resolveCodAmount(order),
    note: order.note || order.notes || undefined,
    item_description: describeItems(order.items) || undefined,
    total_lot: Math.max(1, order.items?.length ?? 1),
    delivery_type: 0,
  };
}

class SteadfastService {
  private get baseUrl(): string {
    return trimSlash(env.STEADFAST_BASE_URL);
  }

  private assertConfigured(): void {
    if (!env.STEADFAST_API_KEY || !env.STEADFAST_SECRET_KEY) {
      throw new SteadfastApiError(
        "Steadfast API credentials are not configured.",
        503,
        null,
        "setup",
      );
    }
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    this.assertConfigured();
    const url = new URL(`${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
    appendQuery(url, options.query);

    let response: globalThis.Response;
    let text: string;
    try {
      response = await fetch(url, {
        method: options.method ?? "GET",
        headers: {
          "Api-Key": env.STEADFAST_API_KEY,
          "Secret-Key": env.STEADFAST_SECRET_KEY,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      text = await response.text();
    } catch {
      throw new SteadfastApiError(
        "Steadfast did not answer. Try again in a minute.",
        504,
        null,
        "network",
      );
    }
    const data = text ? this.parseJson(text) : null;

    // Some refusals arrive as HTTP 200 with the real code in the body.
    const bodyStatus = Number((data as { status?: unknown } | null)?.status);
    const status =
      response.ok && Number.isInteger(bodyStatus) && bodyStatus >= 400 && bodyStatus < 600
        ? bodyStatus
        : response.status;

    if (status === 401 || status === 403) {
      // Never passed on as 401: the admin would read it as "signed out".
      throw new SteadfastApiError(
        "Steadfast refused the shop's API keys. Check STEADFAST_API_KEY and STEADFAST_SECRET_KEY on the server.",
        502,
        data,
        "setup",
      );
    }
    if (status >= 400) {
      throw new SteadfastApiError(
        refusalMessage(data) ?? `Steadfast request failed with status ${status}`,
        status,
        data,
        status >= 500 ? "network" : "rejected",
      );
    }

    return data as T;
  }

  private parseJson(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  createOrder(payload: SteadfastCreateOrderPayload) {
    return this.request<SteadfastJson>("/create_order", {
      method: "POST",
      body: payload,
    });
  }

  bulkCreateOrder(payloads: SteadfastCreateOrderPayload[]) {
    return this.request<SteadfastJson>("/create_order/bulk-order", {
      method: "POST",
      body: { data: payloads },
    });
  }

  getStatusByConsignmentId(consignmentId: string) {
    return this.request<SteadfastJson>(
      `/status_by_cid/${encodeURIComponent(consignmentId)}`,
    );
  }

  getStatusByInvoice(invoice: string) {
    return this.request<SteadfastJson>(
      `/status_by_invoice/${encodeURIComponent(invoice)}`,
    );
  }

  getStatusByTrackingCode(trackingCode: string) {
    return this.request<SteadfastJson>(
      `/status_by_trackingcode/${encodeURIComponent(trackingCode)}`,
    );
  }

  getBalance() {
    return this.request<SteadfastJson>("/get_balance");
  }

  createReturnRequest(payload: Record<string, unknown>) {
    return this.request<SteadfastJson>("/create_return_request", {
      method: "POST",
      body: payload,
    });
  }

  getReturnRequest(id: string) {
    return this.request<SteadfastJson>(
      `/get_return_request/${encodeURIComponent(id)}`,
    );
  }

  getReturnRequests(query?: Record<string, unknown>) {
    return this.request<SteadfastJson>("/get_return_requests", { query });
  }

  getPayments(query?: Record<string, unknown>) {
    return this.request<SteadfastJson>("/payments", { query });
  }

  getPaymentById(id: string) {
    return this.request<SteadfastJson>(`/payments/${encodeURIComponent(id)}`);
  }

  getPoliceStations(query?: Record<string, unknown>) {
    return this.request<SteadfastJson>("/police_stations", { query });
  }

  /** Not in Steadfast's public document, so an account may not have it. */
  getCustomerScore(phone: string) {
    return this.request<SteadfastJson>(
      `/fraud_check/score/${encodeURIComponent(phone)}`,
    );
  }
}

export const steadfastService = new SteadfastService();
