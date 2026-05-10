# Phase 1 launch checklist (engineering + GTM)

Use this as the exit gate before widening NJ pilots beyond the control group.

## Product readiness

- [ ] End-to-end onboarding completes with Stripe subscription + POS connector healthy + catalog indexed.
- [ ] Tenant JWT auth enforced on mutating APIs; bootstrap secrets rotated after provisioning.
- [ ] RLS policies exercised via automated negative cross-tenant tests (See `@orvia/db` integration suite).
- [ ] SMS path honors TCPA consent rows and reconciliation worker clears stuck sends.
- [ ] Phase 1 API gates (`pnpm --filter @orvia/api run test:gates` with `DATABASE_URL`) cover reserve, SMS consent send, promo snapshot; CI runs migrations + full test suite against Postgres.
- [ ] Staff pickup queue (`/staff/pickup`) can claim, complete, and release reservations aligned with POS conflict behavior.
- [ ] Customer CSV import profile + dry-run (`/api/v1/customers/import-profile`, import-csv) usable without engineer intervention.
- [ ] Loyalty backfill endpoint (`POST /api/v1/loyalty/backfill`) idempotent via ledger external references; reconciliation report passes spot checks.

## Compliance & legal

- [ ] Cannabis counsel sign-off on SMS/TCPA scripts and municipal tax overlays (including SEEF posture).
- [ ] Privacy notice + retention rules published per dispensary brand requirements.

## Security & SOC 2 evidence

- [ ] Access reviews documented quarterly; vendor list current (Stripe, Twilio, hosting).
- [ ] Change management tied to GitHub PRs; emergency fixes documented in incident tickets.
- [ ] Encryption inventory lists KMS usage (`ORVIA_DATA_DEK_BASE64`) and Stripe/Twilio secrets rotation owners.

## Operations

- [ ] Status page (`/api/v1/status/summary`) wired to external uptime checks.
- [ ] Runbooks validated for POS outage (`docs/runbooks/pos-sync-outage.md`) and SMS failures (`docs/runbooks/twilio-sms-failures.md`).
- [ ] Backups + restore drill recorded.

## Performance & reliability

- [ ] CI green on `pnpm turbo build && pnpm turbo test`.
- [ ] k6 catalog script executed (`loadtests/catalog.js`) against staging with realistic tokens.
- [ ] Playwright smoke (`pnpm --filter @orvia/web test:e2e`) passing against preview URL.

## Go-to-market

- [ ] Pilot agreements + implementation fee invoicing through Stripe.
- [ ] Weekly scorecard for locations live and net MRR vs Phase 1 targets.
