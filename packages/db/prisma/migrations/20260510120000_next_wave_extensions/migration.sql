-- Next wave: billing metadata, connector health, marketing suppressions + RLS

ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "billing_plan_key" TEXT;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "billing_metadata" JSONB;

ALTER TABLE "pos_connections" ADD COLUMN IF NOT EXISTS "last_error_at" TIMESTAMPTZ(6);
ALTER TABLE "pos_connections" ADD COLUMN IF NOT EXISTS "consecutive_failures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "pos_connections" ADD COLUMN IF NOT EXISTS "health_json" JSONB;

CREATE TABLE "marketing_suppressions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "address_normalized" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_suppressions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "marketing_suppressions_tenant_id_channel_address_normalized_key" ON "marketing_suppressions"("tenant_id", "channel", "address_normalized");
CREATE INDEX "marketing_suppressions_tenant_id_idx" ON "marketing_suppressions"("tenant_id");

ALTER TABLE "marketing_suppressions" ADD CONSTRAINT "marketing_suppressions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "marketing_suppressions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_ctx_marketing_suppressions" ON "marketing_suppressions"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );
