import { describe, expect, it } from "vitest";

describe("@orvia/db", () => {
  it("exports prisma helper shape", async () => {
    const mod = await import("./index.js");
    expect(typeof mod.withTenant).toBe("function");
  });
});
