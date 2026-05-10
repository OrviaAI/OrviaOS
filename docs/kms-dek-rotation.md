# KMS and data encryption key (DEK) rotation

## Model

- **Master keys** live in AWS KMS, GCP KMS, or Vault transit.
- **Data encryption keys (DEKs)** are 32-byte AES-256 keys used by `@orvia/shared` envelope helpers (`encryptEnvelopeUtf8` / `decryptEnvelopeUtf8`).
- At runtime the app loads a DEK either from **env** (`ORVIA_DATA_DEK_BASE64`, development only) or by **decrypting an envelope** stored next to the app using KMS (`KmsEnvelopeDataKeyProvider` stub in [packages/shared/src/kms.ts](../packages/shared/src/kms.ts)).

## Rotation procedure

1. Generate a new DEK in KMS (or locally for dev).
2. **Re-encrypt** existing ciphertext columns in a maintenance window (batch job per tenant or global), or dual-read old/new DEKs during migration.
3. Update the KMS envelope or secret manager reference the app reads at boot.
4. Revoke old KMS grants after verification.

Record rotation events in change management (SOC 2 CC6.1 evidence).

## Threat model (summary)

- DEK never logged; only ciphertext DEK stored if using KMS envelope pattern.
- Tenant-bound PII HMAC keys remain separate (`ORVIA_PII_HMAC_KEY`).
