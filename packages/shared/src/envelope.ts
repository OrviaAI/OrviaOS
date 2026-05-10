import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_LEN = 12;
const TAG_LEN = 16;

/** AES-256-GCM envelope (DEK must be 32 bytes). Encode wire format as base64(iv||ciphertext||tag). */
export function encryptEnvelopeUtf8(plaintext: string, dek32: Buffer): string {
  if (dek32.length !== 32) throw new Error("DEK must be 32 bytes");
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, dek32, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, enc, tag]).toString("base64");
}

export function decryptEnvelopeUtf8(blobB64: string, dek32: Buffer): string {
  if (dek32.length !== 32) throw new Error("DEK must be 32 bytes");
  const buf = Buffer.from(blobB64, "base64");
  if (buf.length < IV_LEN + TAG_LEN) throw new Error("invalid_blob");
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(buf.length - TAG_LEN);
  const ciphertext = buf.subarray(IV_LEN, buf.length - TAG_LEN);
  const decipher = createDecipheriv(ALGO, dek32, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/** Resolve DEK from ORVIA_DATA_DEK_BASE64 (32-byte key base64-encoded). */
export function loadDataDekFromEnv(): Buffer | null {
  const b64 = process.env.ORVIA_DATA_DEK_BASE64;
  if (!b64) return null;
  const buf = Buffer.from(b64, "base64");
  return buf.length === 32 ? buf : null;
}
