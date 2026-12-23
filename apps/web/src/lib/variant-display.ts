import { getEffectivePrice, getOptionEffectivePrice } from "@/lib/pricing";
import type { Product, ProductVariant, ProductVariantOption } from "@/types/shared";

/**
 * How a variant group's options are drawn:
 * - "image": any option has a swatch photo → photo tiles
 * - "size":  a Size group of short labels with one shared price → compact boxes
 * - "size-detail": a Size group written as `M = Chest 42", Length 26"` →
 *            boxes for the codes, with the chosen size's measurements below
 * - "tile":  everything else (e.g. Single / Double battery) → labelled tiles,
 *            with each option's price when the options are priced differently
 */
export type SwatchKind = "image" | "size" | "size-detail" | "tile";

export function swatchKind(group: ProductVariant): SwatchKind {
  if (group.options.some((option) => option.image)) return "image";
  const sizeGroup = /size/i.test(group.name) && !groupHasOwnPrices(group);
  if (sizeGroup && group.options.every((option) => option.value.length <= 5)) {
    return "size";
  }
  if (sizeGroup && group.options.every((option) => parseSizeOption(option.value))) {
    return "size-detail";
  }
  return "tile";
}

export interface SizeDetail {
  code: string;
  details: string;
  /** e.g. [{ label: "Chest", value: '42"' }]; empty when not in that form */
  measures: { label: string; value: string }[];
}

/** One measurement: a name, a number and perhaps a unit. */
const MEASURE = /([a-z][a-z .]*?)\s*(\d[\d.]*(?:\s*(?:"|''|in\b|inch\b|cm\b))?)/gi;

/** Reads `M = Chest 42", Length 26", Sleeve 8.5"`, with or without the commas (also `M: …`). */
export function parseSizeOption(value: string): SizeDetail | null {
  const match = value.match(/^\s*([A-Za-z0-9]{1,5})\s*[=:]\s*(.+?)\s*$/);
  if (!match) return null;
  const details = match[2];
  const measures = [...details.matchAll(MEASURE)].map((m) => ({ label: m[1].trim(), value: m[2] }));
  const allRead = !details.replace(MEASURE, "").replace(/[\s,;]/g, "");
  return {
    code: match[1].toUpperCase(),
    details,
    measures: allRead ? measures : [],
  };
}

/** The short name for a chosen option: "M" rather than the whole size line. */
export function optionLabel(group: ProductVariant, value: string) {
  return swatchKind(group) === "size-detail"
    ? (parseSizeOption(value)?.code ?? value)
    : value;
}

/** The group's name without a colon typed at the end; the page adds its own. */
export function groupLabel(group: ProductVariant) {
  return group.name.replace(/[\s:]+$/, "");
}

export function groupHasOwnPrices(group: ProductVariant) {
  return group.options.some((option) => typeof option.price === "number");
}

/** The groups a shopper has to choose from. */
export function variantGroups(product: Product): ProductVariant[] {
  return (product.variants ?? []).filter((group) => group.name && group.options?.length);
}

/** The first option of every group. */
export function defaultSelection(product: Product): Record<string, string> {
  return Object.fromEntries(
    variantGroups(product).map((group) => [group.name, group.options[0]?.value ?? ""]),
  );
}

/** What a chosen set of options costs, priced the way the server does. */
export function priceSelection(product: Product, selected: Record<string, string>) {
  const options = variantGroups(product)
    .map((group) => group.options.find((option) => option.value === selected[group.name]))
    .filter(Boolean) as ProductVariantOption[];

  // The last selected option that carries its own price wins, matching how
  // the cart has always priced variant lines.
  const optionPrice = [...options]
    .reverse()
    .find((option) => typeof option.price === "number")?.price;
  // An option's own price is its regular price, less the same taka discount
  // as the product; the server prices the order line the same way.
  const regularPrice = optionPrice ?? product.price;
  const unitPrice =
    optionPrice === undefined
      ? getEffectivePrice(product)
      : getOptionEffectivePrice(product, optionPrice);

  return {
    unitPrice,
    comparePrice: unitPrice < regularPrice ? regularPrice : undefined,
    sku: options
      .map((option) => option.sku)
      .filter(Boolean)
      .join(" / "),
    image: [...options].reverse().find((option) => option.image)?.image,
  };
}
