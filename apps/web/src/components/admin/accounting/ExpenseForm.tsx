"use client";
import { useState } from "react";
import { closePanel } from "@/components/admin/PopPanel";
import { Button, FieldLabel, Input, Select, Switch } from "@/components/ui";
import { api, apiErrorMessage } from "@/lib/api";
import type { Expense, ExpenseType } from "@/types/shared";
import { COSTS, dhakaToday, EXPENSES, NOT_COSTS } from "./expenses";

const options = (types: ExpenseType[]) =>
  types.map((type) => (
    <option key={type} value={type}>
      {EXPENSES[type].label}
    </option>
  ));

/** Adds an expense, or corrects one. Lives inside a PopPanel. */
export function ExpenseForm({
  expense,
  onSaved,
}: {
  expense?: Expense;
  /** Told the day of the expense, which may be outside the period on screen. */
  onSaved: (day: string) => void;
}) {
  const [type, setType] = useState<ExpenseType>(expense?.type ?? "ads");
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [day, setDay] = useState(expense?.day ?? dhakaToday);
  const [note, setNote] = useState(expense?.note ?? "");
  const [everyMonth, setEveryMonth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (form: Element, action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      closePanel(form);
      if (!expense) {
        setAmount("");
        setNote("");
        setEveryMonth(false);
      }
      onSaved(day);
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
        const body = { type, amount: Number(amount), day, note: note.trim() };
        void run(e.currentTarget, () =>
          expense ? api.saveExpense(expense._id, body) : api.addExpense({ ...body, everyMonth }),
        );
      }}
    >
      <FieldLabel label="Amount (৳)">
        <Input
          type="number"
          inputMode="decimal"
          min={1}
          step="any"
          required
          data-start
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </FieldLabel>
      <div className="grid grid-cols-2 gap-3">
        <FieldLabel label="Type" className="min-w-0">
          <Select value={type} onChange={(e) => setType(e.target.value as ExpenseType)}>
            <optgroup label="Business costs">{options(COSTS)}</optgroup>
            <optgroup label="Not a cost">{options(NOT_COSTS)}</optgroup>
          </Select>
        </FieldLabel>
        <FieldLabel label="Date" className="min-w-0">
          <Input
            type="date"
            required
            max={dhakaToday()}
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </FieldLabel>
      </div>
      <FieldLabel label="Note">
        <Input
          maxLength={200}
          placeholder="Optional"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </FieldLabel>
      {type === "stock" && (
        <p className="text-xs text-fg-muted">
          Doesn’t lower your profit now. Each item counts as a cost when it sells.
        </p>
      )}
      {type === "owner" && (
        <p className="text-xs text-fg-muted">
          Money you take for yourself. It doesn’t lower the shop’s profit.
        </p>
      )}
      {!expense && (
        <Switch checked={everyMonth} onChange={setEveryMonth} label="Add this every month">
          Add this every month
        </Switch>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy} className="flex-1">
          {busy ? "Saving…" : expense ? "Save" : "Add expense"}
        </Button>
        {expense && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            className="!text-red-600"
            onClick={(e) => void run(e.currentTarget, () => api.deleteExpense(expense._id))}
          >
            Delete
          </Button>
        )}
      </div>
    </form>
  );
}
