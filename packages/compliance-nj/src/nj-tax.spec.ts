import { describe, expect, it } from "vitest";
import { computeNjRetailTaxLine, NJ_STATE_MICRO_BASIS } from "./nj-retail-tax.js";

describe("NJ retail tax line", () => {
  it("applies 6.625% state half-up on $100.00 taxable", () => {
    const r = computeNjRetailTaxLine({ taxableAmountCents: 10000n });
    expect(r.stateSalesTaxCents).toBe(663n); // 10000 * 0.06625 = 662.5 → 663
    expect(r.seefRetailLineCents).toBe(0n);
    expect(NJ_STATE_MICRO_BASIS).toBe(6625);
  });
});
