import { z } from "zod";
import { periodFields, resolvePeriod } from "../../ai/period.js";
import { AiToolError } from "../../ai/errors.js";
import { periodInfo } from "../../ai/tools/shared.js";
import { checkNewPayouts } from "../../lib/courier-payouts.js";
import { EXPENSE_TYPES, ExpenseModel } from "../../models/Expense.js";
import { connectorTool } from "../types.js";
import { taka } from "./shared.js";

const period = z.object(periodFields);
const ACCOUNTING = "/api/admin/accounting";

const spentFields = {
  type: z
    .enum(EXPENSE_TYPES)
    .describe(
      '"bills" is rent, electricity, phone and software. "delivery" is any courier except Steadfast, whose charges are already counted. ' +
        '"stock" (goods bought to sell) and "owner" (money taken home) are recorded but do not lower the profit.',
    ),
  amount: z.number().positive().describe("Taka."),
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe("The day it was spent, YYYY-MM-DD. Not in the future."),
  note: z.string().trim().max(200).describe("What it was for, in a few words."),
};

async function findExpense(id: string) {
  const expense = /^[a-f\d]{24}$/i.test(id)
    ? await ExpenseModel.findById(id).select("type amount day note").lean()
    : null;
  if (!expense)
    throw new AiToolError(`No expense "${id}". Its id is in the entries of getSteadfastMoney.`);
  return expense;
}

export const moneyTools = [
  connectorTool({
    name: "getSteadfastMoney",
    title: "Accounting page",
    type: "read",
    description:
      "The shop's accounts, the same as the admin's Accounting page: money that actually arrived. Use this first for any question about " +
      "income, profit, expenses or accounting, because Steadfast is how the shop gets paid. For a period: payouts from Steadfast, cash it " +
      "collected, its charges, money customers paid directly, cost of the goods, damaged goods, every expense with its id, and the profit. " +
      "It first matches any new payouts to orders. If payoutsLeftToCheck is above 0, call again until it is 0 before stating totals. " +
      "For bank and bKash balances, stock value and money still on its way use getMoneyNow.",
    schema: period,
    handler: async (input, ctx) => {
      const resolved = resolvePeriod(input);
      let payoutsLeftToCheck: number | null = null;
      let warning: string | undefined;
      try {
        payoutsLeftToCheck = (await checkNewPayouts()).remaining;
      } catch (err) {
        // The saved figures are still worth having when Steadfast is down.
        warning = `Steadfast could not be asked for new payouts (${(err as Error).message}). These are the figures saved earlier and may be incomplete.`;
      }
      const accounts = await ctx.api("GET", ACCOUNTING, {
        query: { from: resolved.from, to: resolved.to },
      });
      return {
        data: {
          period: periodInfo(resolved),
          currency: "BDT",
          ...(warning ? { warning } : {}),
          payoutsLeftToCheck,
          ...accounts,
          notes: [
            "Income counts on the day Steadfast paid it out, not the day of the order.",
            "Direct payments count on the day of the order.",
            "Cost of goods uses what each item cost when it sold; items without a buying price count as ৳0.",
            "notCosts (stock bought, money taken home) is not taken off the profit.",
            "undecided lists old yearly totals the admin still has to add or leave out on the Accounting page. They are not in these figures.",
          ],
        },
      };
    },
  }),

  connectorTool({
    name: "getMoneyNow",
    title: "Where the money is",
    type: "read",
    description:
      "Where the shop's money is right now: the bank, bKash and cash balances the admin last counted, what the shop owes, the Steadfast " +
      "balance, delivered parcels not paid out yet, cash still out for delivery and what the stock cost. sinceCount is what came in and " +
      "went out since that count, so count plus moneyIn minus moneyOut is about what should be there now.",
    schema: z.object({}).strict(),
    handler: async (_input, ctx) => {
      const [now, steadfastBalance] = await Promise.all([
        ctx.api("GET", `${ACCOUNTING}/money`),
        ctx.api("GET", "/api/admin/steadfast/balance").catch(() => null),
      ]);
      return { data: { currency: "BDT", ...now, steadfastBalance } };
    },
  }),

  connectorTool({
    name: "getSalesReport",
    title: "Sales by order date",
    type: "read",
    description:
      "Orders counted on the day they were placed, paid or not: gross sales, discounts, cost of goods, gross profit, and sales by category, " +
      "payment method and source. This is not income. For money that has really arrived, and for profit, use getSteadfastMoney.",
    schema: period,
    handler: async (input, ctx) => {
      const resolved = resolvePeriod(input);
      const report = await ctx.api("GET", "/api/admin/reports", {
        query: { from: resolved.from, to: resolved.to },
      });
      return { data: { period: periodInfo(resolved), currency: "BDT", ...report } };
    },
  }),

  connectorTool({
    name: "getDashboard",
    title: "Dashboard figures",
    type: "read",
    description:
      "The admin Dashboard for a period: orders, revenue, orders by status, revenue per day, items sold, low stock count, " +
      "new customers, gross profit and damaged goods.",
    schema: period,
    handler: async (input, ctx) => {
      const resolved = resolvePeriod(input);
      const stats = await ctx.api("GET", "/api/admin/stats", {
        query: { from: resolved.from, to: resolved.to },
      });
      return { data: { period: periodInfo(resolved), currency: "BDT", ...stats } };
    },
  }),

  connectorTool({
    name: "addExpense",
    title: "Add an expense",
    type: "change",
    description:
      "Add one expense to the Accounting page. Check getSteadfastMoney first when it may already be there. " +
      "everyMonth adds it again each month on the same day, for rent and salaries.",
    schema: z
      .object({
        ...spentFields,
        note: spentFields.note.optional(),
        everyMonth: z.boolean().optional(),
      })
      .strict(),
    handler: async (input, ctx) => {
      const { item } = await ctx.api<{ item: { _id: string } }>("POST", `${ACCOUNTING}/expenses`, {
        body: input,
      });
      return {
        data: { added: item },
        summary: `Added expense ${taka(input.amount)} (${input.note || input.type}) on ${input.day}${input.everyMonth ? ", every month" : ""}`,
      };
    },
  }),

  connectorTool({
    name: "changeExpense",
    title: "Change an expense",
    type: "change",
    description:
      "Correct one expense. Its id is in the entries of getSteadfastMoney. Fields left out stay as they are.",
    schema: z
      .object({
        id: z.string(),
        type: spentFields.type.optional(),
        amount: spentFields.amount.optional(),
        day: spentFields.day.optional(),
        note: spentFields.note.optional(),
      })
      .strict(),
    handler: async ({ id, ...changes }, ctx) => {
      const before = await findExpense(id);
      const { item } = await ctx.api<{ item: { amount: number; day: string } }>(
        "PATCH",
        `${ACCOUNTING}/expenses/${id}`,
        { body: changes },
      );
      return {
        data: { saved: item },
        summary: `Changed expense ${taka(before.amount)} on ${before.day} to ${taka(item.amount)} on ${item.day}`,
        before,
      };
    },
  }),

  connectorTool({
    name: "removeExpense",
    title: "Remove an expense",
    type: "change",
    description:
      "Take one expense off the Accounting page. Its id is in the entries of getSteadfastMoney.",
    schema: z.object({ id: z.string() }).strict(),
    handler: async ({ id }, ctx) => {
      const before = await findExpense(id);
      await ctx.api("DELETE", `${ACCOUNTING}/expenses/${id}`);
      return {
        data: { removed: before },
        summary: `Removed expense ${taka(before.amount)} (${before.note || before.type}) on ${before.day}`,
        before,
      };
    },
  }),

  connectorTool({
    name: "listSteadfastPayouts",
    title: "Steadfast payouts",
    type: "read",
    description:
      "Steadfast's payouts, newest first, with amount, date, status and how many parcels need a look. Open one with getSteadfastPayout.",
    schema: z.object({ page: z.number().int().min(1).default(1) }).strict(),
    handler: async ({ page }, ctx) => ({
      data: await ctx.api("GET", "/api/admin/steadfast/payouts", { query: { page } }),
    }),
  }),

  connectorTool({
    name: "getSteadfastPayout",
    title: "One Steadfast payout",
    type: "read",
    description:
      "Every parcel inside one payout, matched to the shop's orders: cash collected, delivery charge, and problems. " +
      '"short" means less cash than the order asked for; "no_order" means no order in the shop matches.',
    schema: z.object({ payoutId: z.string().trim().min(1).max(60) }).strict(),
    handler: async ({ payoutId }, ctx) => ({
      data: await ctx.api(
        "POST",
        `/api/admin/steadfast/payouts/${encodeURIComponent(payoutId)}/check`,
        { body: {} },
      ),
    }),
  }),

  connectorTool({
    name: "listUnpaidParcels",
    title: "Delivered but not paid",
    type: "read",
    description:
      "Delivered cash-on-delivery parcels that no matched Steadfast payout has included yet, oldest first, with the total owed. " +
      "Run getSteadfastMoney first so new payouts are matched.",
    schema: z.object({}).strict(),
    handler: async (_input, ctx) => ({
      data: await ctx.api("GET", "/api/admin/steadfast/payouts/unpaid"),
    }),
  }),
];
