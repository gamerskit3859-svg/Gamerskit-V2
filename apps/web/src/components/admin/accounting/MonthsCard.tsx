import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Accounts } from "@/types/shared";
import { taka } from "./expenses";

const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });

/** The months of a year, newest first, from the first with any money in it. */
export function MonthsCard({
  months,
  onOpen,
}: {
  months: Accounts["months"];
  onOpen: (month: string) => void;
}) {
  const first = months.findIndex((row) => row.moneyIn || row.goods || row.expenses);
  if (first < 0) return null;
  return (
    <Card padding="sm" className="min-w-0">
      <h2 className="text-base font-semibold tracking-tight">Month by month</h2>
      <table className="mt-2 w-full text-right text-xs tabular-nums sm:text-sm">
        <thead className="text-xs text-fg-muted">
          <tr>
            <th scope="col" className="py-2 text-left font-medium">
              Month
            </th>
            <th scope="col" className="py-2 font-medium">
              Money in
            </th>
            <th scope="col" className="py-2 font-medium">
              Costs
            </th>
            <th scope="col" className="py-2 font-medium">
              Profit
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line border-t border-line">
          {months
            .slice(first)
            .reverse()
            .map((row) => (
              <tr key={row.month}>
                <th scope="row" className="text-left font-medium">
                  <button
                    type="button"
                    onClick={() => onOpen(row.month)}
                    className="min-h-11 pr-2 underline underline-offset-2 hover:opacity-70"
                  >
                    {monthName(row.month)}
                  </button>
                </th>
                <td>{taka(row.moneyIn)}</td>
                <td>{taka(row.goods + row.expenses)}</td>
                <td className={cn("font-semibold", row.profit < 0 && "text-red-600")}>
                  {taka(row.profit)}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </Card>
  );
}
