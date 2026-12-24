import { ExpenseModel, MonthlyExpenseModel } from "../models/Expense.js";
import { MoneyCountModel } from "../models/MoneyCount.js";
import { fillMissingCosts } from "./costs.js";
import { addDueExpenses, addUp, monthAfter, type SpentRow } from "./expenses.js";
import { moveOldExpenses } from "./old-expenses.js";
import { getMoneyOnTheWay, getSteadfastMoney, getStockValue } from "./steadfast-money.js";
import { buildDhakaDateRangeFilter, dhakaOrderDateKey, type DateRangeFilter } from "./timezone.js";

const days = (from: string, to: string) =>
  buildDhakaDateRangeFilter(from, to) as Required<DateRangeFilter>;

function monthsBetween(
  from: string,
  to: string,
): Array<{ month: string; from: string; to: string }> {
  const months = [];
  for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = monthAfter(month)) {
    const [year, number] = month.split("-").map(Number);
    const last = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
    months.push({
      month,
      from: from > `${month}-01` ? from : `${month}-01`,
      to: to < last ? to : last,
    });
  }
  return months;
}

/** What the shop earned and spent between two Dhaka days, both included. */
export async function getAccounts(from: string, to: string) {
  const [undecided] = await Promise.all([moveOldExpenses(), addDueExpenses(), fillMissingCosts()]);
  const [money, entries, monthly] = await Promise.all([
    getSteadfastMoney(days(from, to)),
    ExpenseModel.find({ day: { $gte: from, $lte: to } })
      .select("type amount note day monthly")
      .sort({ day: -1, createdAt: -1 })
      .lean<Array<SpentRow & { _id: unknown; note: string; monthly?: boolean }>>(),
    MonthlyExpenseModel.find()
      .select("type amount note dayOfMonth nextMonth")
      .sort({ createdAt: 1 })
      .lean(),
  ]);
  const spent = addUp(entries);

  const today = dhakaOrderDateKey();
  const all = monthsBetween(from, to).filter((entry) => entry.from <= today);
  const months =
    all.length < 2 || all.length > 12
      ? []
      : await Promise.all(
          all.map(async (part) => {
            const own = await getSteadfastMoney(days(part.from, part.to));
            const costs = addUp(
              entries.filter((row) => row.day >= part.from && row.day <= part.to),
            );
            return {
              month: part.month,
              moneyIn: own.moneyIn.total,
              goods: own.costOfGoods + own.damagedCost,
              expenses: costs.costsTotal,
              profit: own.leftAfterGoods - costs.costsTotal,
            };
          }),
        );

  return {
    from,
    to,
    ...money,
    expenses: spent.costs,
    expensesTotal: spent.costsTotal,
    /** Stock bought and money taken home: spent, but not a cost. */
    notCosts: spent.notCosts,
    profit: money.leftAfterGoods - spent.costsTotal,
    months,
    entries,
    monthly,
    undecided,
  };
}

/** Where the shop's money is at this moment. */
export async function getMoneyNow() {
  const [count, onTheWay, stock] = await Promise.all([
    MoneyCountModel.findOne().sort({ createdAt: -1 }).lean(),
    getMoneyOnTheWay(),
    getStockValue(),
  ]);
  return { count, sinceCount: count && (await movedSince(count.createdAt)), ...onTheWay, stock };
}

/**
 * Money in and out since the last count, to check the next one against. An
 * expense from an earlier day was already missing from the till when counted.
 */
async function movedSince(at: Date) {
  const day = dhakaOrderDateKey(at);
  await addDueExpenses();
  const [money, spent] = await Promise.all([
    getSteadfastMoney({ $gte: at, $lt: new Date() }),
    ExpenseModel.find({ $or: [{ day: { $gt: day } }, { day, createdAt: { $gt: at } }] })
      .select("amount")
      .lean<Array<{ amount: number }>>(),
  ]);
  return {
    moneyIn: money.moneyIn.total,
    moneyOut: spent.reduce((sum, row) => sum + row.amount, 0),
  };
}
