import type { IconTone } from "@/components/ui";
import { optionLabel } from "@/lib/variant-display";
import type { StockBoard, StockProduct } from "@/lib/api";

/** One countable thing: a product without options, or one option. */
export interface StockUnit {
  key: string;
  /** "M" or "Single battery"; empty for a product without options. */
  label: string;
  selected: Record<string, string>;
  stock: number;
  /** Ordered in the last 30 days. */
  sold: number;
  /** Ordered but not with the courier yet. */
  notSent: number;
}

export function unitsOf(
  product: StockProduct,
  board: Pick<StockBoard, "sold" | "notSent">,
): StockUnit[] {
  const sold = board.sold[product._id];
  const notSent = board.notSent[product._id];
  const groups = (product.variants ?? []).filter((group) => group.options?.length);
  if (groups.length === 0) {
    return [
      {
        key: "",
        label: "",
        selected: {},
        stock: product.stock,
        sold: sold?.total ?? 0,
        notSent: notSent?.total ?? 0,
      },
    ];
  }
  return groups.flatMap((group) =>
    group.options.map((option) => {
      const key = `${group.name}|${option.value}`;
      return {
        key,
        // "XL = Chest 52, Length 31" is enough as "XL" here.
        label: optionLabel(group, option.value).split("=")[0].trim() || option.value,
        selected: { [group.name]: option.value },
        stock: Number(option.stock) || 0,
        sold: sold?.options[key] ?? 0,
        notSent: notSent?.options[key] ?? 0,
      };
    }),
  );
}

/** At or below this many left, it is time to reorder. */
const LOW = 3;

export type StockState = "buy" | "low" | "empty" | "ok";

/** Units ordered beyond what there was, across all options. */
export function unitsToBuy(units: StockUnit[]): number {
  return units.reduce((sum, unit) => sum + Math.max(0, -unit.stock), 0);
}

export function unitsLeft(units: StockUnit[]): number {
  return units.reduce((sum, unit) => sum + Math.max(0, unit.stock), 0);
}

/** One word for a product: the most pressing thing about any of its options. */
export function stockState(units: StockUnit[]): StockState {
  if (unitsToBuy(units) > 0) return "buy";
  if (unitsLeft(units) === 0) return "empty";
  // An option nobody can get any more counts too: M and L left, XL gone.
  return units.some((unit) => unit.stock <= LOW) ? "low" : "ok";
}

export const STATE_TONES: Record<StockState, IconTone> = {
  buy: "danger",
  low: "warning",
  empty: "neutral",
  ok: "success",
};

export function stateText(units: StockUnit[]): string {
  const buy = unitsToBuy(units);
  return buy > 0 ? `Buy ${buy}` : `${unitsLeft(units)} left`;
}
