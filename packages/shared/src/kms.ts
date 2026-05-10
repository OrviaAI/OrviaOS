/**
 * DEK resolution — production should decrypt an envelope via AWS KMS / GCP KMS.
 * Env-only mode loads ORVIA_DATA_DEK_BASE64 (32-byte key, base64).
 */

export interface DataKeyProvider {
  /** Returns 32-byte AES data encryption key. */
  getDataEncryptionKey(): Promise<Buffer>;
}

export class EnvDataKeyProvider implements DataKeyProvider {
  async getDataEncryptionKey(): Promise<Buffer> {
    const raw = process.env.ORVIA_DATA_DEK_BASE64;
    if (!raw) throw new Error("ORVIA_DATA_DEK_BASE64 is required for EnvDataKeyProvider");
    const buf = Buffer.from(raw, "base64");
    if (buf.length !== 32) throw new Error("DEK must decode to 32 bytes");
    return buf;
  }
}

/**
 * Stub for KMS envelope: expects locally decrypted DEK in env for CI;
 * replace `decrypt` with AWS KMS Decrypt / GCP Decrypt against stored ciphertext DEK.
 */
export class KmsEnvelopeDataKeyProvider implements DataKeyProvider {
  constructor(private readonly dekBase64: string) {}

  async getDataEncryptionKey(): Promise<Buffer> {
    const buf = Buffer.from(this.dekBase64, "base64");
    if (buf.length !== 32) throw new Error("envelope DEK must be 32 bytes");
    return buf;
  }
}
