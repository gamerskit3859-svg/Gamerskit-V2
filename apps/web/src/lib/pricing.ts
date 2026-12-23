export type PricedProduct = {
  price: number;
  compareAtPrice?: number | null;
};

// compareAtPrice is this codebase's discount-price field (admin UI labels it
// "Discount price"): when set and lower than price, it's the effective price.
export function getEffectivePrice(product: PricedProduct): number {
  return product.compareAtPrice != null &&
    product.compareAtPrice > 0 &&
    product.compareAtPrice < product.price
    ? product.compareAtPrice
    : product.price;
}

/**
 * The product's discount in taka: price minus discount price, or 0 when the
 * product is not on discount.
 */
export function getDiscountAmount(product: PricedProduct): number {
  return Math.max(0, product.price - getEffectivePrice(product));
}

/**
 * What a customer pays for a variant option with its own price. The override
 * is the option's regular price, and the product's discount comes off it as
 * the same taka amount: ৳2,500 → ৳2,200 is ৳300 off, so a ৳2,600 option sells
 * for ৳2,300. Never below ৳0. Without a discount it is the override.
 */
export function getOptionEffectivePrice(
  product: PricedProduct,
  optionPrice: number,
): number {
  return Math.max(0, optionPrice - getDiscountAmount(product));
}
