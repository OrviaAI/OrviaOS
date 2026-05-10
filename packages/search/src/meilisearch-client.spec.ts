import { describe, expect, it, vi } from "vitest";
import { searchProducts } from "./meilisearch-client.js";
import { asTenantId } from "./branded.js";

describe("searchProducts guard", () => {
  it("always passes tenant filter to Meilisearch query", async () => {
    const search = vi.fn().mockResolvedValue({ hits: [] });
    const index = vi.fn(() => ({ search }));
    const client = { index } as never;

    const tid = asTenantId("550e8400-e29b-41d4-a716-446655440000");
    await searchProducts(tid, "indica", { client });

    expect(search).toHaveBeenCalledWith(
      "indica",
      expect.objectContaining({
        filter: `tenant_id = "${tid}"`,
      })
    );
  });

  it("uses per-tenant index uid slug", async () => {
    const search = vi.fn().mockResolvedValue({ hits: [] });
    const index = vi.fn(() => ({ search }));
    const client = { index } as never;
    const tid = asTenantId("550e8400-e29b-41d4-a716-446655440000");
    await searchProducts(tid, "x", { client });
    expect(index).toHaveBeenCalledWith("products_550e8400e29b41d4a716446655440000");
  });
});
