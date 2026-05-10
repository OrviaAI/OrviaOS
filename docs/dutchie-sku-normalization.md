# Dutchie SKU & external ID normalization

## Canonical external key

`external_item_key` is **uppercased** and **trimmed** (`normalizeExternalItemKey`). Webhook payloads may carry mixed casing; we normalize before `external_product_maps` lookup.

## Conflict rules

1. **Duplicate external ID in one payload** — if two rows normalize to the same key but different display titles, the ingest records `duplicate_external_key_divergent_title:<KEY>` in `pos_connections.health_json.ingest_conflicts` and keeps the first row’s mapping.

2. **Stable mapping** — `@@unique([tenantId, posConnectionId, externalItemKey])` guarantees one SKU association per external key per connector instance. Re-ingests update inventory on the mapped package rather than creating a second SKU.

3. **Two external IDs → one SKU** — not auto-merged; create an explicit mapping workflow (future) if POS splits variants.

## Operational replay

Failed ingests land in `integration_dlq`. Replay via `POST /api/v1/admin/integration-dlq/:id/replay` with `x-internal-admin-secret`.
