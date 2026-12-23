"use client";
import { useEffect, useState } from "react";
import { api, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { describeScore } from "@/lib/courier";
import { formatSmartDateTime } from "@/lib/format";
import type { CustomerCheck as Check, Order } from "@/types/shared";
import { Button, Pill } from "@/components/ui";

/**
 * How likely this customer is to take the parcel: their earlier orders here,
 * and their delivery record across all Steadfast sellers.
 */
export function CustomerCheck({
  order,
  onChecked,
}: {
  order: Order;
  onChecked: (score: Order["courierScore"]) => void;
}) {
  const [history, setHistory] = useState<Check["history"] | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const phone = order.customer?.phone;
  useEffect(() => {
    let cancelled = false;
    const token = getAdminToken();
    if (!token) return;
    api
      .getCustomerCheck(order._id, token)
      .then((result) => {
        if (!cancelled) setHistory(result.history);
      })
      .catch(() => {
        // The score below still works without it.
      });
    return () => {
      cancelled = true;
    };
  }, [order._id, phone]);

  const check = async () => {
    const token = getAdminToken();
    if (!token) return;
    setChecking(true);
    setError(null);
    try {
      const result = await api.checkCustomer(order._id, token);
      setHistory(result.history);
      onChecked(result.score ?? undefined);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  const verdict = describeScore(order);
  const score = verdict ? order.courierScore : undefined;
  const facts = score
    ? [
        score.parcels && score.parcels !== "0" ? `${score.parcels} parcels` : null,
        score.cancelled && score.cancelled !== "0" ? `${score.cancelled} cancelled` : null,
        score.reports
          ? `${score.reports} seller report${score.reports === 1 ? "" : "s"}`
          : null,
        score.level ? `level: ${score.level}` : null,
      ].filter(Boolean)
    : [];

  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-fg-muted">Steadfast record</p>
          {verdict ? (
            <Pill tone={verdict.tone} className="mt-1">
              {verdict.label}
            </Pill>
          ) : (
            <p className="mt-0.5 text-sm">Not checked yet</p>
          )}
        </div>
        <Button size="sm" variant="secondary" disabled={checking || !phone} onClick={check}>
          {checking ? "Checking…" : verdict ? "Check again" : "Check customer"}
        </Button>
      </div>
      {score && (
        <p className="mt-1.5 text-[11px] text-fg-muted">
          {facts.length > 0 && `${facts.join(" · ")} · `}
          checked {score.checkedAt ? formatSmartDateTime(score.checkedAt) : "earlier"}
        </p>
      )}
      {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
      {history && (
        <p className="mt-1.5 text-[11px] text-fg-muted">
          {history.orders === 0
            ? "First order with your shop."
            : `${history.orders} other order${history.orders === 1 ? "" : "s"} with your shop: ${history.delivered} delivered, ${history.failed} returned or cancelled.`}
        </p>
      )}
    </div>
  );
}
