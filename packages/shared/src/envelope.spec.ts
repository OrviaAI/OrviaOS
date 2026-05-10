import { describe, expect, it } from "vitest";
import { decryptEnvelopeUtf8, encryptEnvelopeUtf8 } from "./envelope.js";

describe("envelope", () => {
  it("roundtrips utf8", () => {
    const dek = Buffer.alloc(32, 7);
    const blob = encryptEnvelopeUtf8("hello π", dek);
    expect(decryptEnvelopeUtf8(blob, dek)).toBe("hello π");
  });
});
