# SOC 2 evidence hooks

- **Access**: RBAC enforced in API + RLS in Postgres; impersonation writes `audit_events`.
- **Change management**: GitHub PR required; CI must pass `turbo build` + `turbo test`.
- **Vendor risk**: Stripe, Twilio, Redis, Postgres tracked in vendor register (extend).
