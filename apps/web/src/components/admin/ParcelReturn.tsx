"use client";
import { useState } from "react";
import { api, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { formatSmartDateTime } from "@/lib/format";
import type { Order } from "@/types/shared";
import { Button, Input } from "@/components/ui";

const RETURN_LABELS: Record<string, string> = {
  sending: "Being sent to Steadfast",
  pending: "Waiting for Steadfast",
  approved: "Approved",
  processing: "On its way back",
  completed: "Returned to you",
  cancelled: "Cancelled by Steadfast",
};

/** Ask Steadfast to bring a parcel back, and follow that request. */
export function ParcelReturn({
  order,
  onChange,
}: {
  order: Order;
  onChange: (order: Order) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: (token: string) => Promise<{ order: Order }>) => {
    const token = getAdminToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      onChange((await action(token)).order);
      setOpen(false);
      setReason("");
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const request = order.courier?.returnRequest;
  const closed = !request?.status || request.status === "cancelled";

  return (
    <div className="mt-3 border-t border-line pt-3">
      {request?.status && (
        <div className="flex items-start justify-between gap-2 text-xs">
          <div className="min-w-0">
            <p className="text-fg-muted">Return request</p>
            <p className="mt-0.5 font-medium">
              {RETURN_LABELS[request.status] ?? request.status}
            </p>
            <p className="mt-0.5 break-words text-[11px] text-fg-muted">
              {request.createdAt && `Asked ${formatSmartDateTime(request.createdAt)}`}
              {request.reason && ` · ${request.reason}`}
            </p>
          </div>
          {request.id && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => run((token) => api.refreshParcelReturn(order._id, token))}
            >
              {busy ? "Checking…" : "Update"}
            </Button>
          )}
        </div>
      )}
      {closed &&
        (open ? (
          <form
            className={request?.status ? "mt-3" : undefined}
            onSubmit={(e) => {
              e.preventDefault();
              void run((token) => api.requestParcelReturn(order._id, reason.trim(), token));
            }}
          >
            <Input
              autoFocus
              maxLength={300}
              aria-label="Reason for the return"
              placeholder="Reason (optional)"
              value={reason}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="mt-2 flex gap-2">
              <Button size="sm" type="submit" disabled={busy}>
                {busy ? "Sending…" : "Request return"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
            </div>
            <p className="mt-1.5 text-[11px] text-fg-muted">
              Steadfast will bring the parcel back to you. The order status stays as it is.
            </p>
          </form>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            className={request?.status ? "mt-3" : undefined}
            onClick={() => setOpen(true)}
          >
            Ask for the parcel back
          </Button>
        ))}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </div>
  );
}
