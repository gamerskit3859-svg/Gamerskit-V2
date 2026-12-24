"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import { Button, Card, Input } from "@/components/ui";
import { api, apiErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatBDT, formatRelativeTime } from "@/lib/format";
import type { MoneyNow, MoneyRow } from "@/types/shared";
import { taka } from "./expenses";

const total = (rows: Array<{ amount: number | string }>) =>
  rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);

function Line({ label, hint, amount }: { label: ReactNode; hint?: ReactNode; amount: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-sm">
      <dt className="min-w-0 break-words">
        {label}
        {hint && <span className="block text-xs text-fg-muted">{hint}</span>}
      </dt>
      <dd className="shrink-0 font-medium tabular-nums">{taka(amount)}</dd>
    </div>
  );
}

const parcels = (count: number) => `${count} parcel${count === 1 ? "" : "s"}`;

/** What the shop has, owes and still has coming, at this moment. */
export function MoneyCard({
  money,
  onSaved,
}: {
  money: MoneyNow;
  onSaved: (money: MoneyNow) => void;
}) {
  const [editing, setEditing] = useState(false);
  const { count, sinceCount, deliveredNotPaid, outForDelivery, stock } = money;
  const counted = total(count?.accounts ?? []);
  const change = sinceCount ? sinceCount.moneyIn - sinceCount.moneyOut : 0;
  const expected = sinceCount ? counted + change : null;

  return (
    <Card padding="sm" className="min-w-0">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">Where your money is</h2>
        {!editing && (
          <Button
            size="sm"
            variant="secondary"
            className="no-print"
            onClick={() => setEditing(true)}
          >
            {count ? "Update" : "Add balances"}
          </Button>
        )}
      </div>
      {editing ? (
        <CountForm
          money={money}
          expected={expected}
          onCancel={() => setEditing(false)}
          onSaved={(next) => {
            onSaved(next);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <p className="text-xs text-fg-muted">
            {count
              ? `You counted ${formatRelativeTime(count.createdAt)}.`
              : "Add what you have in the bank, bKash and cash to see it all together."}
          </p>
          <dl className="mt-1 divide-y divide-line">
            {count?.accounts.map((row, i) => (
              <Line key={i} label={row.name} amount={row.amount} />
            ))}
            {sinceCount && (sinceCount.moneyIn > 0 || sinceCount.moneyOut > 0) && (
              <Line
                label="Since you counted"
                hint={`${formatBDT(sinceCount.moneyIn)} came in, ${formatBDT(sinceCount.moneyOut)} went out. You should now have about ${taka(counted + change)}.`}
                amount={change}
              />
            )}
            <Line
              label={
                <Link href="/admin/courier" className="underline underline-offset-2">
                  With Steadfast
                </Link>
              }
              hint={`${parcels(deliveredNotPaid.parcels)} delivered, not paid to you yet`}
              amount={deliveredNotPaid.amount}
            />
            <Line
              label="In stock"
              hint={
                stock.withoutBuyingPrice > 0
                  ? `At buying price. ${stock.withoutBuyingPrice} product${stock.withoutBuyingPrice === 1 ? " has" : "s have"} none yet.`
                  : "At buying price"
              }
              amount={stock.value}
            />
            {count?.owed.map((row, i) => (
              <Line key={i} label={`You owe ${row.name}`} amount={-row.amount} />
            ))}
          </dl>
          {count && (
            <div className="flex justify-between gap-4 border-t border-line-strong py-2 text-sm font-semibold">
              <span>Altogether</span>
              <span className="tabular-nums">
                {taka(counted + change + deliveredNotPaid.amount + stock.value - total(count.owed))}
              </span>
            </div>
          )}
          {outForDelivery.parcels > 0 && (
            <p className="mt-1 text-xs text-fg-muted">
              Not counted: {formatBDT(outForDelivery.amount)} to collect from{" "}
              {parcels(outForDelivery.parcels)} still on the way.
            </p>
          )}
        </>
      )}
    </Card>
  );
}

type Draft = { id: number; name: string; amount: string };

let nextId = 0;
const draft = (name = "", amount = ""): Draft => ({ id: (nextId += 1), name, amount });
const drafts = (rows: MoneyRow[]) => rows.map((row) => draft(row.name, String(row.amount)));

function CountForm({
  money,
  expected,
  onSaved,
  onCancel,
}: {
  money: MoneyNow;
  expected: number | null;
  onSaved: (money: MoneyNow) => void;
  onCancel: () => void;
}) {
  const [accounts, setAccounts] = useState(() =>
    money.count?.accounts.length
      ? drafts(money.count.accounts)
      : [draft("Bank"), draft("bKash"), draft("Cash")],
  );
  const [owed, setOwed] = useState(() => drafts(money.count?.owed ?? []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const off = expected === null ? 0 : Math.round(total(accounts) - expected);

  const save = async () => {
    setBusy(true);
    setError(null);
    const filled = (rows: Draft[]) =>
      rows
        .filter((row) => row.name.trim())
        .map((row) => ({ name: row.name.trim(), amount: Number(row.amount) || 0 }));
    try {
      onSaved(await api.saveMoneyCount({ accounts: filled(accounts), owed: filled(owed) }));
    } catch (err) {
      setError(apiErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form
      className="mt-2 grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Rows
        title="You have"
        placeholder="Bank, bKash, cash"
        add="Add account"
        rows={accounts}
        onChange={setAccounts}
      />
      <Rows
        title="You owe"
        placeholder="Supplier’s name"
        add="Add someone you owe"
        rows={owed}
        onChange={setOwed}
      />
      {off !== 0 && (
        <p className={cn("text-xs", off < 0 ? "text-amber-700" : "text-fg-soft")}>
          {off < 0
            ? `${formatBDT(-off)} less than expected. Is there an expense you haven’t added?`
            : `${formatBDT(off)} more than expected.`}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Rows({
  title,
  placeholder,
  add,
  rows,
  onChange,
}: {
  title: string;
  placeholder: string;
  add: string;
  rows: Draft[];
  onChange: (rows: Draft[]) => void;
}) {
  const change = (id: number, part: Partial<Draft>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...part } : row)));
  return (
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-2 text-xs font-medium uppercase tracking-wide text-fg-soft">
        {title}
      </legend>
      {rows.map((row) => (
        <div
          key={row.id}
          className="grid grid-cols-[minmax(0,1fr)_7.5rem_2.25rem] items-center gap-2"
        >
          <Input
            aria-label="Name"
            placeholder={placeholder}
            maxLength={60}
            required={Number(row.amount) > 0}
            value={row.name}
            onChange={(e) => change(row.id, { name: e.target.value })}
          />
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            aria-label={`Amount for ${row.name || "this row"}`}
            placeholder="৳0"
            className="text-right tabular-nums"
            value={row.amount}
            onChange={(e) => change(row.id, { amount: e.target.value })}
          />
          <button
            type="button"
            aria-label={`Remove ${row.name || "this row"}`}
            onClick={() => onChange(rows.filter((other) => other.id !== row.id))}
            className="flex h-9 w-9 items-center justify-center rounded-full text-fg-muted hover:bg-bg-soft"
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...rows, draft()])}
        className="inline-flex min-h-9 items-center gap-1.5 justify-self-start text-xs font-medium text-fg-soft hover:text-foreground"
      >
        <Plus size={14} /> {add}
      </button>
    </fieldset>
  );
}
