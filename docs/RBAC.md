# RBAC matrix (summary)

| Role | Tenant scope | Billing | Integrations | Marketing | Floor / budtender |
|------|----------------|---------|--------------|-----------|-------------------|
| owner | all locations | yes | yes | yes | yes |
| admin | configurable | optional | yes | yes | yes |
| location_manager | assigned | no | no | limited | yes |
| budtender | assigned | no | no | no | customer assist |
| marketer | all / campaign | no | no | yes | no |
| auditor_readonly | read | no | no | read | read |

Internal roles (`support_l1`, `support_l2`, `engineer`, `finance`, `compliance`) default **deny** cross-tenant access except audited impersonation flows.
