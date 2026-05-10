# RLS CI verification

CI runs `packages/db` integration tests that:

1. Start PostgreSQL (Testcontainers on GitHub Actions).
2. Apply all Prisma migrations (`prisma migrate deploy`).
3. Enable **FORCE ROW LEVEL SECURITY** so non-superuser roles respect policies (see migration `20260510120100_force_row_level_security`).
4. Create a non-superuser database role with DML grants only.
5. Assert row counts under `SET LOCAL app.tenant_id` cannot see other tenants’ rows.

## Local run

Requires Docker:

```bash
cd packages/db
RUN_RLS_TEST=1 pnpm exec vitest run src/rls.integration.spec.ts
```

## Failure triage

- **Grant errors**: ensure migrations ran; role has `USAGE` on schema `public` and table privileges.
- **Zero rows everywhere**: confirm `set_config('app.tenant_id', …, true)` runs inside the same transaction as the query.
- **Superuser bypass**: integration test must **not** use the `postgres` superuser for assertions—use the restricted role only.
