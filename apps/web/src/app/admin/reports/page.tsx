"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Package,
  Plus,
  ReceiptText,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { PopPanel } from "@/components/admin/PopPanel";
import { ExpenseForm } from "@/components/admin/accounting/ExpenseForm";
import { ExpenseList, MonthlyList } from "@/components/admin/accounting/ExpenseList";
import { MoneyCard } from "@/components/admin/accounting/MoneyCard";
import { MonthsCard } from "@/components/admin/accounting/MonthsCard";
import { ProfitCard } from "@/components/admin/accounting/ProfitCard";
import { dhakaToday, taka } from "@/components/admin/accounting/expenses";
import { Button, Loader, StatCard } from "@/components/ui";
import { api, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { cn } from "@/lib/cn";
import { formatBDT } from "@/lib/format";
import type { Accounts, MoneyNow } from "@/types/shared";

/** "2026-12" for a month, "2026" for a year. */
type Period = string;

const isYear = (period: Period) => period.length === 4;

function rangeOf(period: Period): { from: string; to: string } {
  if (isYear(period)) return { from: `${period}-01-01`, to: `${period}-12-31` };
  const [year, month] = period.split("-").map(Number);
  return {
    from: `${period}-01`,
    to: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  };
}

function step(period: Period, by: 1 | -1): Period {
  if (isYear(period)) return String(Number(period) + by);
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + by, 1)).toISOString().slice(0, 7);
}

function nameOf(period: Period): string {
  if (isYear(period)) return period;
  return new Date(`${period}-01T00:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

const NOTICE =
  "no-print mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800";

export default function AccountingPage() {
  const [period, setPeriod] = useState<Period>(() => dhakaToday().slice(0, 7));
  const [accounts, setAccounts] = useState<Accounts | null>(null);
  const [money, setMoney] = useState<MoneyNow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Goes up whenever the figures should be read again. */
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const [nextAccounts, nextMoney] = await Promise.all([
          api.getAccounts(rangeOf(period)),
          api.getMoneyNow(),
        ]);
        if (cancelled) return;
        setAccounts(nextAccounts);
        setMoney(nextMoney);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err));
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [period, version]);

  const payouts = useNewPayouts(refresh);
  const today = dhakaToday();
  const isNow = period === (isYear(period) ? today.slice(0, 4) : today.slice(0, 7));
  const missing = accounts?.productsWithoutBuyingPrice ?? [];

  return (
    <div className="print-area">
      <AdminPageHeader
        title="Accounting"
        description="Sales count on the day the money reaches you."
        actions={
          <>
            <PopPanel
              title="Add expense"
              buttonClassName="no-print inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-neutral-950 px-4 text-xs font-semibold tracking-wide text-white transition-colors hover:bg-neutral-800 md:rounded-full"
              button={
                <>
                  <Plus size={15} /> Add expense
                </>
              }
            >
              <ExpenseForm
                onSaved={(day) => {
                  if (!day.startsWith(period)) setPeriod(day.slice(0, 7));
                  refresh();
                }}
              />
            </PopPanel>
            <Button
              size="sm"
              variant="secondary"
              className="no-print"
              disabled={!accounts}
              onClick={() => window.print()}
            >
              Download PDF
            </Button>
          </>
        }
      >
        <div className="mt-3 flex flex-wrap items-center gap-2 sm:mt-5 sm:gap-3">
          <div className="flex items-center gap-1 rounded-full border border-line bg-white p-1">
            <StepButton label="Earlier" onClick={() => setPeriod(step(period, -1))}>
              <ChevronLeft size={17} />
            </StepButton>
            <span
              aria-live="polite"
              className="min-w-28 text-center sm:min-w-32 text-sm font-semibold"
            >
              {nameOf(period)}
            </span>
            <StepButton label="Later" disabled={isNow} onClick={() => setPeriod(step(period, 1))}>
              <ChevronRight size={17} />
            </StepButton>
          </div>
          <div
            role="group"
            aria-label="Show"
            className="no-print inline-flex rounded-full border border-line bg-bg-soft p-1"
          >
            {[
              {
                label: "Month",
                on: !isYear(period),
                to: () => (period === today.slice(0, 4) ? today.slice(0, 7) : `${period}-12`),
              },
              { label: "Year", on: isYear(period), to: () => period.slice(0, 4) },
            ].map((tab) => (
              <button
                key={tab.label}
                type="button"
                aria-pressed={tab.on}
                onClick={() => {
                  if (!tab.on) setPeriod(tab.to());
                }}
                className={cn(
                  "h-8 rounded-full px-3 text-xs sm:px-4 font-medium transition-colors",
                  tab.on ? "bg-foreground text-background" : "text-fg-soft hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {payouts.checking && (
            <span role="status" className="no-print text-xs text-fg-muted">
              Looking for new payouts…
            </span>
          )}
        </div>
      </AdminPageHeader>

      {error && (
        <p
          role="alert"
          className="no-print mb-3 rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}{" "}
          <button
            type="button"
            onClick={refresh}
            className="font-medium underline underline-offset-2"
          >
            Try again
          </button>
        </p>
      )}
      {payouts.failed && (
        <p className={NOTICE}>
          Steadfast could not be asked for new payouts, so the newest ones may be missing here.{" "}
          <button
            type="button"
            onClick={payouts.check}
            className="font-medium underline underline-offset-2"
          >
            Try again
          </button>
        </p>
      )}
      {accounts?.undecided.map((old) => (
        <OldTotal key={old._id} old={old} onSettled={refresh} />
      ))}
      {missing.length > 0 && (
        <p className={NOTICE}>
          Profit looks higher than it is, because{" "}
          {missing.length === 1 ? "one item" : `${missing.length} items`} sold without a buying
          price: {missing.slice(0, 3).join(", ")}
          {missing.length > 3 ? ` and ${missing.length - 3} more` : ""}. Add it in{" "}
          <Link href="/admin/products" className="font-medium underline underline-offset-2">
            Products
          </Link>
          .
        </p>
      )}

      {!accounts || !money ? (
        !error && <Loader page />
      ) : (
        <div className={cn("transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard
              label="Money in"
              icon={Wallet}
              iconTone="success"
              value={taka(accounts.moneyIn.total)}
              hint={`${accounts.steadfast.payouts} Steadfast payout${accounts.steadfast.payouts === 1 ? "" : "s"}`}
            />
            <StatCard
              label="Goods"
              icon={Package}
              iconTone="info"
              value={taka(accounts.costOfGoods + accounts.damagedCost)}
              hint={
                accounts.damagedCost > 0
                  ? `${formatBDT(accounts.damagedCost)} of it damaged`
                  : "What they cost you"
              }
            />
            <StatCard
              label="Expenses"
              icon={ReceiptText}
              iconTone="warning"
              value={taka(accounts.expensesTotal)}
              hint="Ads, salaries and bills"
            />
            <StatCard
              label="Profit"
              icon={TrendingUp}
              iconTone={accounts.profit < 0 ? "danger" : "accent"}
              tone={accounts.profit < 0 ? "negative" : accounts.profit > 0 ? "positive" : "default"}
              value={taka(accounts.profit)}
              hint={
                accounts.moneyIn.total > 0
                  ? `${Math.round((accounts.profit / accounts.moneyIn.total) * 100)}% of money in`
                  : "No money in yet"
              }
            />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.4fr_1fr] xl:items-start">
            <div className="grid min-w-0 gap-4">
              {accounts.months.length > 0 && (
                <MonthsCard months={accounts.months} onOpen={setPeriod} />
              )}
              <ProfitCard accounts={accounts} />
              <ExpenseList entries={accounts.entries} onChanged={refresh} />
            </div>
            <div className="grid min-w-0 gap-4">
              <MoneyCard money={money} onSaved={setMoney} />
              {accounts.monthly.length > 0 && (
                <MonthlyList entries={accounts.monthly} onChanged={refresh} />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StepButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="no-print flex h-8 w-8 items-center justify-center rounded-full hover:bg-bg-soft disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** Matches payouts that came in since the last visit, then reads the figures again. */
function useNewPayouts(onNew: () => void) {
  const [state, setState] = useState<"checking" | "done" | "failed">("checking");

  const look = useCallback(async () => {
    const token = getAdminToken();
    if (!token) return;
    let found = 0;
    try {
      // A few payouts per request, so a long backlog cannot time out.
      for (;;) {
        const result = await api.checkNewPayouts(token);
        found += result.checked;
        if (result.remaining === 0 || result.checked === 0) break;
      }
      setState("done");
    } catch {
      setState("failed");
    }
    if (found > 0) onNew();
  }, [onNew]);

  useEffect(() => {
    void (async () => {
      await look();
    })();
  }, [look]);

  return {
    checking: state === "checking",
    failed: state === "failed",
    check: () => {
      setState("checking");
      void look();
    },
  };
}

/** A total from the old page for a whole year. Only the owner knows what it holds. */
function OldTotal({
  old,
  onSettled,
}: {
  old: Accounts["undecided"][number];
  onSettled: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const settle = async (add: boolean) => {
    setBusy(true);
    await api.settleOldExpense(old._id, add).catch(() => null);
    onSettled();
    setBusy(false);
  };
  const span =
    old.from.endsWith("-01-01") && old.to.endsWith("-12-31")
      ? old.from.slice(0, 4)
      : `${old.from} to ${old.to}`;
  return (
    <div className={NOTICE}>
      <p>
        You once saved {formatBDT(old.total)} of expenses for the whole of {span}. If its months
        already include that, leave it out so it isn’t counted twice.
      </p>
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void settle(false)}>
          Leave it out
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void settle(true)}>
          Add it
        </Button>
      </div>
    </div>
  );
}
