import { createHmac } from "node:crypto";

/** HMAC-SHA256 lookup for searchable encrypted columns (§G.5). Key must be 32-byte tenant-bound secret. */
export function phoneLookupHmac(key: Buffer, e164Normalized: string): Buffer {
  return createHmac("sha256", key).update(e164Normalized, "utf8").digest();
}
