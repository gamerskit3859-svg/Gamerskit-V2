import { describe, expect, it } from "vitest";
import { getDiscountAmount, getOptionEffectivePrice } from "../src/lib/pricing.js";

describe("getOptionEffectivePrice", () => {
  it("takes the product's discount off an option's own price in taka", () => {
    // ৳2,500 → ৳2,200 is ৳300 off, so a ৳2,600 option sells for ৳2,300.
    const product = { price: 2500, compareAtPrice: 2200 };
    expect(getDiscountAmount(product)).toBe(300);
    expect(getOptionEffectivePrice(product, 2600)).toBe(2300);
    expect(getOptionEffectivePrice(product, 2500)).toBe(2200);
  });

  it("leaves the option price alone when the product has no discount", () => {
    expect(getOptionEffectivePrice({ price: 1000 }, 1200)).toBe(1200);
    expect(getOptionEffectivePrice({ price: 1000, compareAtPrice: null }, 1200)).toBe(1200);
    // A "discount" at or above the price is ignored, as for the product itself.
    expect(getOptionEffectivePrice({ price: 1000, compareAtPrice: 1100 }, 1200)).toBe(1200);
    expect(getOptionEffectivePrice({ price: 0, compareAtPrice: 0 }, 1200)).toBe(1200);
  });

  it("never goes below ৳0", () => {
    expect(getOptionEffectivePrice({ price: 2000, compareAtPrice: 1500 }, 300)).toBe(0);
    expect(getOptionEffectivePrice({ price: 2000, compareAtPrice: 1500 }, 0)).toBe(0);
  });
});
