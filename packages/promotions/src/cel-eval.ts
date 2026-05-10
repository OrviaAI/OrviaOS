/**
 * Deterministic promo evaluation placeholder — swap for CEL runtime against EvaluationContext.
 * Persists audit-friendly snapshot rows via API (`promo_evaluation_snapshots`).
 */
export interface PromoEvalInput {
  celAstJson: unknown;
  contextJson: Record<string, unknown>;
}

export interface PromoEvalResult {
  applied: Array<{ promoId: string; discountCents: number }>;
  stacked: boolean;
  notes: string[];
}

export function evaluatePromoStub(input: PromoEvalInput): PromoEvalResult {
  void input.celAstJson;
  const tier =
    typeof input.contextJson.loyalty === "object" &&
    input.contextJson.loyalty !== null &&
    "tier" in input.contextJson.loyalty
      ? String((input.contextJson.loyalty as { tier?: string }).tier ?? "")
      : "";
  return {
    applied: tier === "vip" ? [{ promoId: "stub_vip", discountCents: 500 }] : [],
    stacked: false,
    notes: ["stub_evaluator"],
  };
}

type DslAst = {
  rules?: Array<{
    when?: { subtotalCentsGte?: number };
    discountCents?: number;
    promoId?: string;
  }>;
};

/** Rule-based DSL subset — ordered rules, first matches win (MVP). */
export function evaluatePromoDslAst(
  celAstJson: unknown,
  contextJson: Record<string, unknown>
): PromoEvalResult {
  const ast = celAstJson as DslAst;
  const cart = contextJson.cart as { subtotalCents?: number } | undefined;
  const sub = Number(cart?.subtotalCents ?? 0);
  const applied: PromoEvalResult["applied"] = [];
  const notes: string[] = ["dsl_mvp"];
  for (const rule of ast.rules ?? []) {
    const min = rule.when?.subtotalCentsGte ?? 0;
    if (sub >= min && rule.discountCents != null && rule.discountCents > 0) {
      applied.push({
        promoId: rule.promoId ?? "dsl_rule",
        discountCents: rule.discountCents,
      });
      break;
    }
  }
  return { applied, stacked: false, notes };
}

export function evaluatePromoUnified(input: PromoEvalInput): PromoEvalResult {
  const ast = input.celAstJson;
  if (
    ast &&
    typeof ast === "object" &&
    ast !== null &&
    "rules" in ast &&
    Array.isArray((ast as DslAst).rules)
  ) {
    return evaluatePromoDslAst(ast, input.contextJson);
  }
  return evaluatePromoStub(input);
}
