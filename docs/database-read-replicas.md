# PostgreSQL read replicas (optional)

## Pattern

- **Writer**: `DATABASE_URL` — all mutations and any transaction that requires `SET LOCAL app.tenant_id` for RLS ([`withTenant`](../packages/db/src/index.ts)).
- **Reader**: optional `DATABASE_READ_URL` — reporting / analytics queries that **do not** rely on session-scoped RLS, or that run `SET LOCAL app.tenant_id` on the same connection before reads.

## Failover

For Phase 1 pilots, a **single primary** with connection pooling (PgBouncer) is sufficient. When introducing replicas:

1. Route Prisma read replicas through a dedicated `PrismaClient` or `$extends` with `datasourceUrl` override for read-only queries.
2. Never execute `withTenant` work against a replica lagging behind the writer without accepting staleness.
3. Document RPO/RTO with infrastructure (RDS multi-AZ, etc.).

## RLS note

Row Level Security policies apply on **every** connection including replicas **once** `app.tenant_id` is set in the session/transaction. Replica connections must still set tenant context for tenant-scoped selects.
