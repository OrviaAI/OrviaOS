import { decryptEnvelopeUtf8, encryptEnvelopeUtf8, loadDataDekFromEnv } from "./envelope.js";

export interface OpenPosAuth {
  apiKey?: string;
  refreshToken?: string;
  webhookSecret?: string;
}

/** Merge envelope-encrypted secrets from `auth_json` for connector calls. */
export function openPosAuthJson(authJson: unknown): OpenPosAuth {
  const o = (authJson ?? {}) as Record<string, unknown>;
  const dek = loadDataDekFromEnv();
  let apiKey = typeof o.apiKey === "string" ? o.apiKey : undefined;
  if (!apiKey && typeof o.apiKeyEnc === "string" && dek) {
    apiKey = decryptEnvelopeUtf8(o.apiKeyEnc, dek);
  }
  let refreshToken = typeof o.refreshToken === "string" ? o.refreshToken : undefined;
  if (!refreshToken && typeof o.refreshTokenEnc === "string" && dek) {
    refreshToken = decryptEnvelopeUtf8(o.refreshTokenEnc, dek);
  }
  return {
    apiKey,
    refreshToken,
    webhookSecret: typeof o.webhookSecret === "string" ? o.webhookSecret : undefined,
  };
}

/** Persist API key / refresh token with envelope encryption when DEK is configured. */
export function sealPosAuthJson(raw: Record<string, unknown>): Record<string, unknown> {
  const dek = loadDataDekFromEnv();
  const next: Record<string, unknown> = { ...raw };
  if (dek && typeof next.refreshToken === "string") {
    next.refreshTokenEnc = encryptEnvelopeUtf8(next.refreshToken, dek);
    delete next.refreshToken;
  }
  if (dek && typeof next.apiKey === "string" && process.env.ORVIA_ENCRYPT_POS_API_KEYS === "true") {
    next.apiKeyEnc = encryptEnvelopeUtf8(next.apiKey, dek);
    delete next.apiKey;
  }
  return next;
}
