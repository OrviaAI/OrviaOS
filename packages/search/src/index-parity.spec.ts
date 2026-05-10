import { describe, expect, it } from "vitest";
import { skuRowToProductDoc } from "./indexer.js";

describe("Meilisearch doc parity (SKU row → index doc)", () => {
  it("maps tenant_id and preserves title/category", () => {
    expect(
      skuRowToProductDoc({
        id: "550e8400-e29b-41d4-a716-446655440000",
        tenantId: "660e8400-e29b-41d4-a716-446655440001",
        title: "Blue Dream 3.5g",
        category: "flower",
      })
    ).toEqual({
      id: "550e8400-e29b-41d4-a716-446655440000",
      tenant_id: "660e8400-e29b-41d4-a716-446655440001",
      title: "Blue Dream 3.5g",
      category: "flower",
    });
  });

  it("normalizes null category", () => {
    expect(
      skuRowToProductDoc({
        id: "a",
        tenantId: "b",
        title: "T",
        category: null,
      }).category
    ).toBeNull();
  });
});
