import { describe, expect, it } from "vitest";
import { evaluatePromoDslAst, evaluatePromoUnified } from "./cel-eval.js";

describe("promo DSL MVP", () => {
  it("applies first matching rule by subtotal", () => {
    const ast = {
      rules: [
        { when: { subtotalCentsGte: 10_000 }, discountCents: 1000, promoId: "big" },
        { when: { subtotalCentsGte: 5000 }, discountCents: 500, promoId: "medium" },
      ],
    };
    const r = evaluatePromoDslAst(ast, {
      cart: { subtotalCents: 6000 },
    });
    expect(r.applied).toEqual([{ promoId: "medium", discountCents: 500 }]);
  });

  it("falls back to stub evaluator when ast is not DSL-shaped", () => {
    const r = evaluatePromoUnified({
      celAstJson: { cel: true },
      contextJson: {
        loyalty: { tier: "vip" },
      },
    });
    expect(r.applied.length).toBe(1);
    expect(r.applied[0]?.promoId).toBe("stub_vip");
  });
});
