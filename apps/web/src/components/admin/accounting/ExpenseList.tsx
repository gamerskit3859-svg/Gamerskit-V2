"use client";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { closePanel, PopPanel } from "@/components/admin/PopPanel";
import { Button, Card, FieldLabel, IconCircle, Input } from "@/components/ui";
import { api, apiErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatBDT, formatDate } from "@/lib/format";
import type { Expense, MonthlyExpense } from "@/types/shared";
import { ExpenseForm } from "./ExpenseForm";
import { EXPENSES, NOT_COSTS, ordinal } from "./expenses";

const SHOWN = 10;
const ROW =
  "flex min-h-14 w-full items-center gap-3 py-2 text-left transition-opacity hover:opacity-70";

function Row({ entry, detail }: { entry: Expense | MonthlyExpense; detail: string }) {
  const { label, Icon } = EXPENSES[entry.type];
  return (
    <>
      <IconCircle Icon={Icon} tone="neutral" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{entry.note || label}</span>
        <span className="block truncate text-xs text-fg-muted">
          {[entry.note && label, detail].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="shrink-0 text-sm font-semibold tabular-nums">{formatBDT(entry.amount)}</span>
      <ChevronRight size={16} className="no-print shrink-0 text-fg-muted" />
    </>
  );
}

/** Everything spent in the period, newest first. Tap one to correct it. */
export function ExpenseList({ entries, onChanged }: { entries: Expense[]; onChanged: () => void }) {
  const [all, setAll] = useState(false);
  return (
    <Card padding="sm" className="min-w-0">
      <h2 className="text-base font-semibold tracking-tight">Expenses</h2>
      {entries.length === 0 ? (
        <p className="py-6 text-sm text-fg-muted">
          Nothing added for this period yet. Add ads, salaries and bills as you pay them.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {entries.map((entry, i) => (
            // The PDF always lists every one.
            <li key={entry._id} className={cn(!all && i >= SHOWN && "hidden print:block")}>
              <PopPanel
                title="Change expense"
                buttonClassName={ROW}
                button={
                  <Row
                    entry={entry}
                    detail={[
                      formatDate(entry.day),
                      entry.monthly && "every month",
                      NOT_COSTS.includes(entry.type) && "not a cost",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  />
                }
              >
                <ExpenseForm
                  key={[entry.type, entry.amount, entry.day, entry.note].join("|")}
                  expense={entry}
                  onSaved={onChanged}
                />
              </PopPanel>
            </li>
          ))}
        </ul>
      )}
      {!all && entries.length > SHOWN && (
        <Button size="sm" variant="ghost" className="no-print mt-2" onClick={() => setAll(true)}>
          Show all {entries.length}
        </Button>
      )}
    </Card>
  );
}

/** Rent and salaries that are added by themselves. */
export function MonthlyList({
  entries,
  onChanged,
}: {
  entries: MonthlyExpense[];
  onChanged: () => void;
}) {
  return (
    <Card padding="sm" className="no-print min-w-0">
      <h2 className="text-base font-semibold tracking-tight">Added every month</h2>
      <ul className="mt-2 divide-y divide-line">
        {entries.map((entry) => (
          <li key={entry._id}>
            <PopPanel
              title={entry.note || EXPENSES[entry.type].label}
              buttonClassName={ROW}
              button={<Row entry={entry} detail={`on the ${ordinal(entry.dayOfMonth)}`} />}
            >
              <MonthlyForm key={entry.amount} entry={entry} onChanged={onChanged} />
            </PopPanel>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function MonthlyForm({ entry, onChanged }: { entry: MonthlyExpense; onChanged: () => void }) {
  const [amount, setAmount] = useState(String(entry.amount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (form: Element, action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      closePanel(form);
      onChanged();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
    setBusy(false);
  };

  return (
    <form
      className="grid gap-3 pt-1"
      onSubmit={(e) => {
        e.preventDefault();
        void run(e.currentTarget, () => api.saveMonthlyExpense(entry._id, Number(amount)));
      }}
    >
      <FieldLabel label="Amount each month (৳)">
        <Input
          type="number"
          inputMode="decimal"
          min={1}
          step="any"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </FieldLabel>
      <p className="text-xs text-fg-muted">
        Counts from the next month on. Months already added stay as they are.
      </p>
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy} className="flex-1">
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          className="!text-red-600"
          onClick={(e) => void run(e.currentTarget, () => api.deleteMonthlyExpense(entry._id))}
        >
          Stop it
        </Button>
      </div>
    </form>
  );
}
