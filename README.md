# OrviaOS — Cannabis Retail OS

Monorepo implementing the **Engineering Guide v3**: tenant-siloed Postgres + RLS, Fastify API, BullMQ workers, Next.js 15 storefront/admin shell, Meilisearch helpers, NJ retail tax utilities, promotion evaluation context (Luxon), and operational primitives (idempotency, SMS outbound rows, scheduled job claims).

## Apps

- **`apps/api`** — REST API (`/healthz`, `/readyz`, inventory reserve, session tenant switch, Stripe + integration webhooks, Dutchie catalog sync stub).
- **`apps/worker`** — BullMQ consumers (`sms.reconcile` repeat + Postgres `scheduled_job_claims`).
- **`apps/web`** — Next.js 15 PWA shell (extend with tenant storefront).

## Packages

- **`@orvia/db`** — Prisma schema, `withTenant()` + `SET LOCAL app.tenant_id`, migrations with RLS policies.
- **`@orvia/units`** — Avoirdupois mass conversion via `decimal.js`.
- **`@orvia/compliance-nj`** — NJ retail sales tax line (6.625% state; SEEF retail default 0 pending counsel).
- **`@orvia/promotions`** — `buildEvaluationContext` for CEL-friendly predicates.
- **`@orvia/search`** — Meilisearch `products_{tenantId}` index naming + tenant filter guard tests.
- **`@orvia/shared`** — HMAC lookup helpers for searchable encrypted PII columns.

## Setup

```bash
cp .env.example .env
pnpm install
pnpm db:generate
# Requires Postgres 16+ with vector extension for full migrate
pnpm db:migrate
pnpm dev   # turbo dev (configure per-app)
```

## Environment

See [`.env.example`](./.env.example).

## CI

GitHub Actions runs install, `prisma validate`, `turbo build`, and `turbo test`.
