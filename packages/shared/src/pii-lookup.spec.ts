import { describe, expect, it } from "vitest";
import { phoneLookupHmac } from "./pii-lookup.js";

describe("phoneLookupHmac", () => {
  it("is deterministic per key + E.164 input", () => {
    const key = Buffer.alloc(32, 7);
    const a = phoneLookupHmac(key, "+15551234567");
    const b = phoneLookupHmac(key, "+15551234567");
    expect(a.equals(b)).toBe(true);
  });
});
