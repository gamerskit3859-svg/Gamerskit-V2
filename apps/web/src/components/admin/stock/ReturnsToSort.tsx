import Link from "next/link";
import { Undo2 } from "lucide-react";
import type { StockBoard } from "@/lib/api";
import { IconCircle } from "@/components/ui";
import { ItemsBackButtons } from "./ItemsBackButtons";

/** Orders that came back and still have to be put away or written off. */
export function ReturnsToSort({
  returns,
  onSorted,
}: {
  returns: StockBoard["returns"];
  onSorted: () => void;
}) {
  if (returns.length === 0) return null;
  return (
    <section className="mb-3 rounded-[var(--radius-lg)] border border-line bg-white p-4 md:mb-4">
      <div className="flex items-center gap-2.5">
        <IconCircle Icon={Undo2} tone="warning" />
        <h2 className="text-sm font-semibold">
          {returns.length === 1 ? "1 order came back" : `${returns.length} orders came back`}: where
          did the items go?
        </h2>
      </div>
      <ul className="mt-2 max-h-72 divide-y divide-line overflow-y-auto">
        {returns.map((order) => (
          <li
            key={order._id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5"
          >
            <div className="min-w-0 flex-1 basis-56 text-sm">
              <p className="truncate font-medium">
                {order.items.map((line) => `${line.quantity} × ${line.title}`).join(", ")}
              </p>
              <p className="text-xs text-fg-muted">
                <Link href={`/admin/orders/${order._id}`} className="underline underline-offset-2">
                  {order.orderNumber}
                </Link>
                {order.customer?.name && ` · ${order.customer.name}`}
              </p>
            </div>
            <ItemsBackButtons orderId={order._id} onDone={onSorted} />
          </li>
        ))}
      </ul>
    </section>
  );
}
