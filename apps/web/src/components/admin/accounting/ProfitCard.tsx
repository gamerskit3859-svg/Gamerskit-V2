import type { ReactNode } from "react";
import Link from "next/link";
import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Accounts } from "@/types/shared";
import { EXPENSES, taka } from "./expenses";

function Line({
  label,
  hint,
  amount,
  strong,
  tone,
}: {
  label: ReactNode;
  hint?: ReactNode;
  amount: number;
  strong?: boolean;
  tone?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4 py-2 text-sm",
        strong && "border-t border-line-strong font-semibold",
      )}
    >
      <dt className="min-w-0">
        {label}
        {hint && <span className="block text-xs font-normal text-fg-muted">{hint}</span>}
      </dt>
      <dd className={cn("shrink-0 tabular-nums", tone, !strong && "font-medium")}>
        {taka(amount)}
      </dd>
    </div>
  );
}

/** From the money that came in, line by line, down to the profit. */
export function ProfitCard({ accounts }: { accounts: Accounts }) {
  const { moneyIn, steadfast } = accounts;
  const kept = steadfast.cashCollected - moneyIn.fromSteadfast;
  // Steadfast's reply does not always list the parcels a payout was for.
  const split = moneyIn.fromSteadfast > 0 && kept >= 0;
  const look = steadfast.parcelsToLookAt;
  return (
    <Card padding="sm" className="min-w-0">
      <h2 className="text-base font-semibold tracking-tight">How your profit adds up</h2>
      <dl className="mt-2">
        <Line
          label={split ? "Cash Steadfast collected" : "Paid out by Steadfast"}
          hint={
            look > 0 && (
              <Link href="/admin/courier" className="underline underline-offset-2">
                {look} parcel{look === 1 ? "" : "s"} to look at
              </Link>
            )
          }
          amount={split ? steadfast.cashCollected : moneyIn.fromSteadfast}
        />
        {split && <Line label="Steadfast’s charges" amount={-kept} />}
        <Line
          label="Paid to you directly"
          hint="bKash, Nagad, and orders you delivered yourself and marked Paid"
          amount={moneyIn.paidDirectlyByCustomers}
        />
        <Line strong label="Money in" amount={moneyIn.total} />
        <Line label="Cost of the goods sold" amount={-accounts.costOfGoods} />
        {accounts.damagedCost > 0 && <Line label="Damaged goods" amount={-accounts.damagedCost} />}
        {accounts.expenses.map((row) => (
          <Line key={row.type} label={EXPENSES[row.type].label} amount={-row.total} />
        ))}
        <Line
          strong
          label="Profit"
          amount={accounts.profit}
          tone={accounts.profit < 0 ? "text-red-600" : "text-emerald-600"}
        />
      </dl>
      {accounts.notCosts.length > 0 && (
        <p className="mt-1 text-xs text-fg-muted">
          Also spent, but not a cost:{" "}
          {accounts.notCosts
            .map((row) => `${EXPENSES[row.type].label.toLowerCase()} ${taka(row.total)}`)
            .join(", ")}
          .
        </p>
      )}
    </Card>
  );
}
