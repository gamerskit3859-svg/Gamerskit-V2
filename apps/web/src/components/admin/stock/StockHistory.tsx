"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, apiErrorMessage, type StockMove } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { cn } from "@/lib/cn";
import { formatBDT, formatDateTime, formatSmartDateTime } from "@/lib/format";
import { Button, Loader } from "@/components/ui";

const REASONS: Record<string, string> = {
  order: "Customer order",
  order_edit: "Order changed",
  cancelled: "Order cancelled",
  returned: "Returned, back in stock",
  returned_damaged: "Returned damaged",
  reopened: "Order going ahead again",
  arrived: "Stock arrived",
  count: "Shelf count",
  adjusted: "Changed by hand",
  edited: "Edited",
  damaged: "Damaged",
};

/** What changed the stock, newest first: of one product, or of all of them. */
export function StockHistory({ productId }: { productId?: string }) {
  const [moves, setMoves] = useState<StockMove[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) return;
    let cancelled = false;
    void api
      .stockHistory({ product: productId, page }, token)
      .then((r) => {
        if (cancelled) return;
        setMoves((prev) => (page === 1 ? r.items : [...prev, ...r.items]));
        setMore(r.hasMore);
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productId, page]);

  if (loading && moves.length === 0) return <Loader />;
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (moves.length === 0) {
    return (
      <p className="py-3 text-sm text-fg-muted">
        No changes yet. Orders, deliveries, counts and damage will show here from now on.
      </p>
    );
  }
  return (
    <>
      <ul className="divide-y divide-line">
        {moves.map((move) => (
          <li key={move._id} className="flex items-start gap-3 py-2.5 text-sm">
            <span
              className={cn(
                "w-12 shrink-0 text-right font-semibold tabular-nums",
                move.change > 0
                  ? "text-emerald-700"
                  : move.change < 0
                    ? "text-red-600"
                    : "text-fg-muted",
              )}
            >
              {move.change > 0 ? "+" : move.change < 0 ? "−" : ""}
              {Math.abs(move.change)}
            </span>
            <div className="min-w-0 flex-1">
              {!productId && <p className="truncate font-medium">{move.title}</p>}
              <p className={productId ? "font-medium" : "text-fg-soft"}>
                {REASONS[move.reason] ?? move.reason}
                {move.option && ` · ${move.option}`}
              </p>
              <p className="mt-0.5 break-words text-xs text-fg-muted">
                <span title={formatDateTime(move.createdAt)}>
                  {formatSmartDateTime(move.createdAt)}
                </span>
                {move.orderId && (
                  <>
                    {" · "}
                    <Link
                      href={`/admin/orders/${move.orderId}`}
                      className="underline underline-offset-2"
                    >
                      {move.orderNumber}
                    </Link>
                  </>
                )}
                {move.reason === "arrived" && move.unitCost
                  ? ` · ${formatBDT(move.unitCost)} each`
                  : ""}
                {move.note && ` · ${move.note}`}
                {move.byEmail && ` · ${move.byEmail.split("@")[0]}`}
              </p>
            </div>
            <span className="shrink-0 text-xs tabular-nums text-fg-muted">{move.after} left</span>
          </li>
        ))}
      </ul>
      {more && (
        <Button
          size="sm"
          variant="secondary"
          className="mt-2"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            setPage((n) => n + 1);
          }}
        >
          {loading ? "Loading…" : "Show older"}
        </Button>
      )}
    </>
  );
}
