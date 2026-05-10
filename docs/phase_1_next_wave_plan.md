# Phase 1 — Next wave implementation plan (AI deferred to Phase 2)

This plan picks up where the scaffold + first implementation pass left off. **All AI/RAG work** (tenant embeddings, pgvector retrieval, budtender widget depth, Assist SSE/WebSocket, grounding pipelines beyond stubs) is **explicitly moved to Phase 2** so Phase 1 can close **data plane, commerce rules, compliance-light engagement, and ops** first—aligned with revenue-first sequencing from the product scope.

---

## Deferred to Phase 2 (AI & intelligent surfaces)

Do **not** schedule these in the next Phase 1 waves:

- pgvector RAG, embedding jobs, chunk ingestion at scale  
- Budtender embed hardening (SRI, CSP, postMessage contract) beyond minimal placeholder  
- Staff Assist overlay, location-bound realtime channel, ID-scan hooks  
- LLM orchestration, tool calling, evaluation harnesses tied to retrieval  

*Optional:* tag AI-related routes/workers with `phase2` in docs or feature flags so product doesn’t depend on them for NJ pilot readiness.

---

## Wave A — Harden the platform (still blocking most revenue paths)

**Goal:** Production-safe tenancy, billing depth, and evidence-friendly security posture.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **Auth & RBAC** | OIDC-ready path *or* documented interim: enforce role checks on Fastify routes using `TenantMembership.role`; separate internal-admin vs tenant scopes; session refresh strategy | Mutating routes deny wrong role; admin routes require internal elevation |
| **RLS assurance** | Testcontainers CI job: migrations apply cleanly; negative tests prove cross-tenant reads/writes fail under RLS | CI green; runbook pointer in `docs/runbooks/` |
| **Secrets / DEK** | Document + implement KMS envelope pattern for `ORVIA_DATA_DEK` (or managed secret rotation); no long-lived DEK only in env for prod | Threat model + rotation procedure recorded |
| **Stripe depth** | Webhooks + products: implementation fee line items; metered SMS usage reporting hooks; feature gates aligned to SKU/tier | Tenant sees correct billing state; blocked features return consistent errors |
| **Replica reads** | Optional: read replica URL + middleware setting `SET LOCAL` only on writer paths | Documented failover / single-URL fallback |

---

## Wave B — POS & catalog truth (Dutchie Plus first)

**Goal:** Read-only POS sync is **reliable**, **observable**, and **maps to internal SKU/package graph**.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **OAuth & tokens** | Secure storage (encrypted refresh); rotation; minimal circuit breaker (fail counts, backoff) | Sync survives token expiry |
| **Ingest pipeline** | Webhook → idempotent process; polling fallback; BullMQ backfill jobs; DLQ replay tooling (API or script) | Duplicate events no-op; backlog drains |
| **Normalization** | External IDs → `Sku` / `Package` / `ExternalProductMap`; conflict rules documented | Catalog browse + reserve targets real rows |
| **Health** | Connector status API fields consumed by admin/dashboard stub | On-call can see last sync, error rate, DLQ depth |

*Defer:* Second connectors (Flowhub, Treez) until Dutchie stable with 2–3 pilots.

---

## Wave C — Search & ATS (no AI)

**Goal:** Storefront and staff can trust **search** and **availability** without ML.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **Meilisearch** | Incremental indexer on SKU/package changes (worker job + debounce); index settings per tenant | Search matches DB after sync |
| **ATS** | Replace heuristic with spec’d formula from engineering guide (inventory + reservations + POS pending rules) | ATS API matches manual reconciliation on sample SKUs |

---

## Wave D — Customers, loyalty accuracy, migrations

**Goal:** Operators can **import** and **trust** loyalty balances.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **Customer CRUD** | Stable staff APIs; search by HMAC; retention/delete flows as required | Audited actions |
| **Imports** | At least one competitor CSV profile (e.g. raw CSV + column mapping) with validation report + dry-run + commit | Pilot can import without engineer |
| **Loyalty backfill** | Idempotent ledger posts from synced sales / import files; reconciliation report | Balance matches source within defined tolerance |

---

## Wave E — Marketing & SMS (TCPA-first)

**Goal:** Campaigns are **sendable** with **compliance guardrails**—without relying on AI.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **Consent & suppression** | Global suppression list; quiet hours enforcement on send path; audit on consent change | Automated tests for consent gate |
| **Twilio production path** | Live Message POST from worker or dedicated sender; status callbacks → update `OutboundMessage`; carrier error surfacing | End-to-end send in staging with real 10DLC |
| **Email (MVP)** | One provider (Postmark or SendGrid): transactional + bounce/complaint webhooks → suppression | Welcome + campaign email path |
| **Segments** | Versioned segment DSL execution (rules engine, not NL) scheduled via existing job patterns | Segment counts stable run-over-run |

---

## Wave F — Reservations & pickup (commerce)

**Goal:** Holds don’t oversell; staff can run pickup **without** AI assist.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **Conflict handling** | Explicit states when POS sells last unit vs hold; customer/staff notification hooks (email/SMS template) | Documented race behavior |
| **Pickup UX** | Minimal staff queue UI (sort, claim, complete) backed by existing APIs | Single-location pilot usable |
| **TTL & workers** | Already partially present—align with conflict states and metrics | Metrics in logs or admin |

---

## Wave G — NJ tax & promotions (rules, not ML)

**Goal:** Receipt-grade tax lines and **deterministic** promos for NJ pilots.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **Municipal rates** | Counsel-reviewed table + wiring from `Location.municipalityCode` | Spot-check municipalities |
| **Medical paths** | Medical flag flows through cart/order snapshot per overlay rules | Documented test vectors |
| **Promo engine MVP** | CEL or agreed DSL subset; deterministic ordering; single stack rule for pilot; `promo_evaluation_snapshot` on cart/checkout | Golden tests for stacking |

---

## Wave H — COA & reviews (trust)

**Goal:** Batch-level COA and moderated reviews **without** Confident Cannabis API in wave zero—optional integration as follow-up in same wave if API keys available.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **COA UX** | Batch COA display on product/batch surfaces; upload/key flow | Staff can attach COA doc |
| **Confident Cannabis** | If licensed: batch linkage API; else defer with explicit “manual COA only” for pilot | Documented |
| **Reviews** | Verified-buyer tie to order; strain-level aggregation optional for pilot | Moderation queue usable |

---

## Wave I — Internal admin, audit, status, economics

**Goal:** Operators and Orvia can **run** the business.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **Admin UI** | Tenant list, Stripe MRR snapshot, connector health, impersonation with ticket ID (extend API stubs) | Support runs without DB access |
| **Audit UX** | Filterable audit timeline for sensitive actions | SOC2 narrative supported |
| **Status** | External status page or Better Stack checks wired to `/api/v1/status/summary` + synthetic flows | Customers see incidents |
| **Economics** | Worker fills snapshots from Stripe + Twilio usage + storage estimates | Monthly rollup trustworthy enough for pilot unit economics |

---

## Wave J — Onboarding & go-live

**Goal:** Standard NJ dispensary can complete onboarding **without engineers**.

| Track | Deliverables | Done when |
|-------|----------------|-----------|
| **Wizard** | Stripe → POS OAuth/API → import → branding checklist → go-live gate with automated checks | Dry-run with fixture tenant |
| **Runbooks** | POS outage, SMS failures, billing dispute — updated for new surfaces | Linked from launch checklist |

---

## Suggested calendar ordering (overlapping sprints)

Approximate **execution order** (parallelize within constraints):

1. **Wave A** (platform) overlaps early with **Wave B** (Dutchie skeleton already exists).  
2. **Wave C** immediately after first successful Dutchie catalog in DB.  
3. **Wave D** parallel with **Wave E** once customers exist in prod-like data.  
4. **Wave F** after inventory + reservations APIs stabilize.  
5. **Wave G** in parallel with pilot tax requirements (counsel gate on SEEF retail).  
6. **Wave H** can trail catalog + batch model by one sprint.  
7. **Wave I** continuous from mid-program; **Wave J** hardens in last third.

---

## Testing gates (minimum for “next wave done”)

| Layer | Requirement |
|-------|-------------|
| Integration | Testcontainers: migrations + RLS negative tests on critical tables |
| API | Fastify inject tests with JWT fixtures for core flows (reserve, consent-gated SMS, promo snapshot) |
| E2E | Playwright: onboarding happy path + pickup queue smoke (no AI) |
| Load | k6 on webhook burst + catalog search + reserve under contention |

---

## Exit criteria for this Phase 1 wave (technical)

- Dutchie read path **production-stable** for pilot count of locations; catalog + search + ATS **trusted** for menus and availability.  
- Loyalty + marketing + reservations + NJ tax/promos **usable** with audit and admin support—**without** AI features.  
- Monitoring, status checks, backups, and launch checklist items **evidence-ready** for SOC 2 Type I prep.

---

## Relationship to other docs

- **`docs/launch-checklist.md`** — update wave-by-wave as streams complete.  
- **`docs/phase2-headless-storefront.md`** / future **Phase 2 AI** doc — AI budtender & retrieval land there, not in this wave plan.
