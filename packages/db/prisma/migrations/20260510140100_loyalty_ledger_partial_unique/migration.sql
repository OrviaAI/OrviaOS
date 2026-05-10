CREATE UNIQUE INDEX IF NOT EXISTS loyalty_ledger_entries_idempotent_unique
ON loyalty_ledger_entries (tenant_id, source_system, external_reference)
WHERE external_reference IS NOT NULL;
