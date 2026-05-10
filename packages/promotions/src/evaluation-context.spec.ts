import { describe, expect, it } from "vitest";
import { buildEvaluationContext } from "./evaluation-context.js";

describe("buildEvaluationContext", () => {
  it("anchors store timezone for happy-hour style rules", () => {
    const ctx = buildEvaluationContext({
      now: new Date("2026-06-01T21:30:00.000Z"),
      promo_timezone_anchor: "store",
      locations_timezone: "America/New_York",
      loyalty: { tier: "silver", points: 100 },
      product: { category: "flower" },
      cart: {},
      location: { id: "loc", state: "NJ" },
    });
    expect(ctx.resolve_zone).toBe("America/New_York");
    expect(ctx.local_time.hour).toBeGreaterThanOrEqual(0);
  });
});
