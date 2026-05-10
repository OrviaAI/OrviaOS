# Runbook: POS sync outage

1. Check connector status in admin (`pos_connections.status`, `last_sync_at`).
2. Inspect `integration_inbound_events` error rates.
3. Pause connector webhook processing if poison queue grows; replay from DLQ after fix.
4. Communicate **catalog stale** mode on status page if ATS beyond SLO.
