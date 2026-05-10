import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { massMgToOuncesDecimal } from "./mass.js";

describe("NJ retail mass math", () => {
  it("converts milligrams to ounces via Decimal (no IEEE float)", () => {
    const oneOzMg = BigInt(new Decimal("28.349523125").mul(1000).toFixed(0));
    const oz = massMgToOuncesDecimal(oneOzMg);
    expect(oz.minus(1).abs().lt("0.0001")).toBe(true);
  });
});
