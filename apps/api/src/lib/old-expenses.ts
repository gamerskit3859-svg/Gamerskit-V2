import { AccountingOverrideModel } from "../models/AccountingOverride.js";
import { ExpenseModel, type ExpenseType } from "../models/Expense.js";

type OldRow = { key: string; type: ExpenseType; note: string; amount: number };
type OldEntry = {
  _id: unknown;
  rangeKey: string;
  ads?: number;
  salaries?: number;
  other?: number;
  refunds?: number;
  shippingExpense?: number;
  customExpenses?: Array<{ id: string; label: string; value: number }>;
};

/**
 * The typed shipping cost is not among them: Steadfast's own charges already
 * come off its payouts, and counting both would count it twice.
 */
function rowsOf(entry: OldEntry): OldRow[] {
  const rows: OldRow[] = [
    { key: "ads", type: "ads", note: "", amount: entry.ads ?? 0 },
    { key: "salaries", type: "salary", note: "", amount: entry.salaries ?? 0 },
    { key: "other", type: "other", note: "", amount: entry.other ?? 0 },
    { key: "refunds", type: "other", note: "Refunds", amount: entry.refunds ?? 0 },
    ...(entry.customExpenses ?? []).map((row) => ({
      key: `custom:${row.id}`,
      type: "other" as const,
      note: row.label,
      amount: row.value,
    })),
  ];
  return rows.filter((row) => row.amount > 0);
}

function isWholeMonth(rangeKey: string): boolean {
  const [from, to] = rangeKey.split("..");
  const [year, month] = from.split("-").map(Number);
  return (
    from.endsWith("-01") && to === new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
  );
}

/** Put one old entry into the dated list on its first day, or leave it out. */
async function settle(entry: OldEntry, add: boolean): Promise<void> {
  const day = entry.rangeKey.split("..")[0];
  for (const row of add ? rowsOf(entry) : []) {
    await ExpenseModel.updateOne(
      { key: `old:${entry.rangeKey}:${row.key}` },
      { $setOnInsert: { type: row.type, note: row.note, amount: row.amount, day } },
      { upsert: true },
    ).catch((err: { code?: number }) => {
      if (err.code !== 11000) throw err;
    });
  }
  await AccountingOverrideModel.updateOne({ _id: entry._id }, { $set: { settledAt: new Date() } });
}

/**
 * Move the amounts typed in for a month into the dated list. A year's total may
 * or may not repeat what its months hold, so only the owner can say: those are
 * returned instead.
 */
export async function moveOldExpenses() {
  const waiting = await AccountingOverrideModel.find({ settledAt: null }).lean<OldEntry[]>();
  const unsure: OldEntry[] = [];
  for (const entry of waiting) {
    if (rowsOf(entry).length === 0 || isWholeMonth(entry.rangeKey)) await settle(entry, true);
    else unsure.push(entry);
  }
  return unsure.map((entry) => {
    const [from, to] = entry.rangeKey.split("..");
    return {
      _id: String(entry._id),
      from,
      to,
      total: rowsOf(entry).reduce((sum, row) => sum + row.amount, 0),
    };
  });
}

export async function settleOldExpense(id: string, add: boolean): Promise<boolean> {
  const entry = await AccountingOverrideModel.findOne({
    _id: id,
    settledAt: null,
  }).lean<OldEntry>();
  if (entry) await settle(entry, add);
  return Boolean(entry);
}
