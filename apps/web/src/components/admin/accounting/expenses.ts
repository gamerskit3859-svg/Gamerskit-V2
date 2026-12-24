import {
  Boxes,
  House,
  Megaphone,
  Package,
  Receipt,
  ReceiptText,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { formatBDT } from "@/lib/format";
import type { ExpenseType } from "@/types/shared";

export const EXPENSES: Record<ExpenseType, { label: string; Icon: LucideIcon }> = {
  ads: { label: "Ads", Icon: Megaphone },
  salary: { label: "Salary", Icon: Users },
  packaging: { label: "Packaging", Icon: Package },
  delivery: { label: "Other delivery", Icon: Truck },
  bills: { label: "Rent and bills", Icon: ReceiptText },
  other: { label: "Other", Icon: Receipt },
  stock: { label: "Stock bought", Icon: Boxes },
  owner: { label: "Taken home", Icon: House },
};

export const COSTS: ExpenseType[] = ["ads", "salary", "packaging", "delivery", "bills", "other"];
/** Spent, but not a cost of the business. */
export const NOT_COSTS: ExpenseType[] = ["stock", "owner"];

/** Today in the shop's timezone, YYYY-MM-DD. */
export function dhakaToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
}

/** "−৳300", where formatBDT would write "৳-300". */
export function taka(amount: number): string {
  const rounded = Math.round(amount);
  return `${rounded < 0 ? "−" : ""}${formatBDT(Math.abs(rounded))}`;
}

/** "5th", for the day of a month. */
export function ordinal(day: number): string {
  const rule = new Intl.PluralRules("en", { type: "ordinal" }).select(day);
  return `${day}${{ one: "st", two: "nd", few: "rd" }[rule as "one" | "two" | "few"] ?? "th"}`;
}
