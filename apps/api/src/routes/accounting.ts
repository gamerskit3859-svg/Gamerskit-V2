import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { getAccounts, getMoneyNow } from "../lib/accounting.js";
import { adminOnlyRequired } from "../lib/auth.js";
import { monthAfter } from "../lib/expenses.js";
import { setPrivateNoStore } from "../lib/http.js";
import { settleOldExpense } from "../lib/old-expenses.js";
import { dhakaOrderDateKey } from "../lib/timezone.js";
import { EXPENSE_TYPES, ExpenseModel, MonthlyExpenseModel } from "../models/Expense.js";
import { MoneyCountModel } from "../models/MoneyCount.js";

const router = Router();

// Salaries and profit are the owner's business, so staff are kept out.
router.use(adminOnlyRequired);
router.use((_req, res, next) => {
  setPrivateNoStore(res);
  next();
});

/** A real calendar day: 2026-02-31 is refused. */
const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-24.")
  .refine((day) => {
    const date = new Date(`${day}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
  }, "This date does not exist.");
const amountSchema = z.number().positive("The amount must be more than 0.").max(1_000_000_000);
const spentFields = {
  type: z.enum(EXPENSE_TYPES),
  amount: amountSchema,
  note: z.string().trim().max(200),
};
const rowsSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(60),
      amount: z.number().min(0).max(1_000_000_000),
    }),
  )
  .max(20);

function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "This could not be saved.";
}

router.get("/", async (req, res) => {
  const range = z.object({ from: daySchema, to: daySchema }).safeParse(req.query);
  if (!range.success || range.data.from > range.data.to) {
    res.status(400).json({ error: "Choose a first and a last day." });
    return;
  }
  res.json(await getAccounts(range.data.from, range.data.to));
});

router.get("/money", async (_req, res) => {
  res.json(await getMoneyNow());
});

router.post("/money", async (req, res) => {
  const parsed = z
    .object({ accounts: rowsSchema, owed: rowsSchema.default([]) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstError(parsed.error) });
    return;
  }
  await MoneyCountModel.create({ ...parsed.data, byEmail: req.user?.email });
  res.status(201).json(await getMoneyNow());
});

router.post("/expenses", async (req, res) => {
  const parsed = z
    .object({
      ...spentFields,
      note: spentFields.note.default(""),
      day: daySchema.refine((day) => day <= dhakaOrderDateKey(), "Choose today or an earlier day."),
      everyMonth: z.boolean().default(false),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstError(parsed.error) });
    return;
  }
  const { everyMonth, ...expense } = parsed.data;
  const item = await ExpenseModel.create({
    ...expense,
    ...(everyMonth ? { monthly: true } : {}),
    byEmail: req.user?.email,
  });
  if (everyMonth) {
    await MonthlyExpenseModel.create({
      type: expense.type,
      amount: expense.amount,
      note: expense.note,
      dayOfMonth: Number(expense.day.slice(8)),
      nextMonth: monthAfter(expense.day.slice(0, 7)),
    });
  }
  res.status(201).json({ item });
});

const isId = (id: string) => mongoose.isValidObjectId(id);

router.patch("/expenses/:id", async (req, res) => {
  const parsed = z
    .object({
      ...spentFields,
      day: daySchema.refine((day) => day <= dhakaOrderDateKey(), "Choose today or an earlier day."),
    })
    .partial()
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstError(parsed.error) });
    return;
  }
  const item = isId(req.params.id)
    ? await ExpenseModel.findByIdAndUpdate(
        req.params.id,
        { $set: parsed.data },
        { new: true },
      ).lean()
    : null;
  if (!item) {
    res.status(404).json({ error: "This expense is no longer here." });
    return;
  }
  res.json({ item });
});

router.delete("/expenses/:id", async (req, res) => {
  const item = isId(req.params.id)
    ? await ExpenseModel.findByIdAndDelete(req.params.id).lean()
    : null;
  if (!item) {
    res.status(404).json({ error: "This expense is no longer here." });
    return;
  }
  res.json({ item });
});

// A new amount counts from the next month on; months already written stay.
router.patch("/monthly/:id", async (req, res) => {
  const parsed = z.object({ amount: amountSchema }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstError(parsed.error) });
    return;
  }
  const item = isId(req.params.id)
    ? await MonthlyExpenseModel.findByIdAndUpdate(
        req.params.id,
        { $set: parsed.data },
        { new: true },
      ).lean()
    : null;
  if (!item) {
    res.status(404).json({ error: "This monthly expense is no longer here." });
    return;
  }
  res.json({ item });
});

router.delete("/monthly/:id", async (req, res) => {
  const item = isId(req.params.id)
    ? await MonthlyExpenseModel.findByIdAndDelete(req.params.id).lean()
    : null;
  if (!item) {
    res.status(404).json({ error: "This monthly expense is no longer here." });
    return;
  }
  res.json({ item });
});

router.post("/undecided/:id", async (req, res) => {
  const parsed = z.object({ add: z.boolean() }).safeParse(req.body);
  if (!parsed.success || !isId(req.params.id)) {
    res.status(400).json({ error: "Say whether to add it." });
    return;
  }
  res.json({ settled: await settleOldExpense(req.params.id, parsed.data.add) });
});

export default router;
