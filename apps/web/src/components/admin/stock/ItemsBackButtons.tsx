"use client";
import { useState } from "react";
import { api, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { Button } from "@/components/ui";
import type { Order } from "@/types/shared";

/** Says where a returned order's items went: on sale again, or a loss. */
export function ItemsBackButtons({
  orderId,
  chosen,
  onDone,
}: {
  orderId: string;
  /** The answer so far; its button is left out. */
  chosen?: Order["itemsBack"];
  onDone: (order: Order) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answer = async (itemsBack: "stock" | "damaged") => {
    const token = getAdminToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      onDone((await api.updateOrder(orderId, { itemsBack }, token)).order);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {chosen !== "stock" && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => answer("stock")}>
            Back to stock
          </Button>
        )}
        {chosen !== "damaged" && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => answer("damaged")}>
            Damaged
          </Button>
        )}
      </div>
      {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
    </div>
  );
}
