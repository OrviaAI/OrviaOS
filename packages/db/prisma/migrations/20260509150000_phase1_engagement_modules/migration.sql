-- Phase 1 — new modules + User password + Batch/Reservation extensions + extended RLS

-- AlterTable
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password_hash" TEXT;

-- AlterTable
ALTER TABLE "batches" ADD COLUMN IF NOT EXISTS "coa_provider_ref" TEXT;
ALTER TABLE "batches" ADD COLUMN IF NOT EXISTS "coa_lab_results_json" JSONB;
ALTER TABLE "batches" ADD COLUMN IF NOT EXISTS "coa_verified_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "customer_id" UUID;
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "pickup_queue_position" INTEGER;
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "conflict_reason" TEXT;

-- CreateTable
CREATE TABLE "segment_definitions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "dsl_json" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "segment_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaigns" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "segment_id" UUID,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "template_body" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "quiet_hours_json" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_chunks" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "source_id" UUID,
    "title" TEXT,
    "body" TEXT NOT NULL,
    "embedding" vector(1536),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_reviews" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sku_id" UUID NOT NULL,
    "customer_id" UUID,
    "rating" INTEGER NOT NULL,
    "body" TEXT,
    "photo_url" TEXT,
    "moderation_status" TEXT NOT NULL DEFAULT 'pending',
    "verified_purchase" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_tiers" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "min_points" INTEGER NOT NULL,
    "perks_json" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_evaluation_snapshots" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cart_key" TEXT NOT NULL,
    "cel_ast_json" JSONB NOT NULL,
    "result_json" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_evaluation_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_dlq" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "connector" TEXT NOT NULL,
    "payload_json" JSONB NOT NULL,
    "error_detail" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_dlq_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "onboarding_progress" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "steps_json" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "onboarding_progress_pkey" PRIMARY KEY ("id")
);

-- ForeignKeys
ALTER TABLE "segment_definitions" ADD CONSTRAINT "segment_definitions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_segment_id_fkey" FOREIGN KEY ("segment_id") REFERENCES "segment_definitions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_sku_id_fkey" FOREIGN KEY ("sku_id") REFERENCES "skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "loyalty_tiers" ADD CONSTRAINT "loyalty_tiers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "promo_evaluation_snapshots" ADD CONSTRAINT "promo_evaluation_snapshots_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "integration_dlq" ADD CONSTRAINT "integration_dlq_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "onboarding_progress" ADD CONSTRAINT "onboarding_progress_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "reservations" ADD CONSTRAINT "reservations_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Unique
CREATE UNIQUE INDEX "segment_definitions_tenant_id_name_version_key" ON "segment_definitions"("tenant_id", "name", "version");
CREATE UNIQUE INDEX "promo_evaluation_snapshots_tenant_id_cart_key_key" ON "promo_evaluation_snapshots"("tenant_id", "cart_key");
CREATE UNIQUE INDEX "onboarding_progress_tenant_id_key" ON "onboarding_progress"("tenant_id");

-- Helpful indexes
CREATE INDEX "segment_definitions_tenant_id_idx" ON "segment_definitions"("tenant_id");
CREATE INDEX "campaigns_tenant_id_idx" ON "campaigns"("tenant_id");
CREATE INDEX "knowledge_chunks_tenant_id_idx" ON "knowledge_chunks"("tenant_id");
CREATE INDEX "product_reviews_tenant_id_sku_id_idx" ON "product_reviews"("tenant_id", "sku_id");
CREATE INDEX "loyalty_tiers_tenant_id_idx" ON "loyalty_tiers"("tenant_id");
CREATE INDEX "promo_evaluation_snapshots_tenant_id_idx" ON "promo_evaluation_snapshots"("tenant_id");
CREATE INDEX "integration_dlq_tenant_id_created_at_idx" ON "integration_dlq"("tenant_id", "created_at");
CREATE INDEX "reservations_tenant_id_status_hold_until_idx" ON "reservations"("tenant_id", "status", "hold_until");

-- Row Level Security — extend coverage beyond customers/inventory/loyalty

ALTER TABLE "locations" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_locations" ON "locations";
CREATE POLICY "tenant_ctx_locations" ON "locations"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "brands" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_brands" ON "brands";
CREATE POLICY "tenant_ctx_brands" ON "brands"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "product_families" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_product_families" ON "product_families";
CREATE POLICY "tenant_ctx_product_families" ON "product_families"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "tenant_strains" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_tenant_strains" ON "tenant_strains";
CREATE POLICY "tenant_ctx_tenant_strains" ON "tenant_strains"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "skus" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_skus" ON "skus";
CREATE POLICY "tenant_ctx_skus" ON "skus"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "batches" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_batches" ON "batches";
CREATE POLICY "tenant_ctx_batches" ON "batches"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "packages" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_packages" ON "packages";
CREATE POLICY "tenant_ctx_packages" ON "packages"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "reservations" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_reservations" ON "reservations";
CREATE POLICY "tenant_ctx_reservations" ON "reservations"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "reservation_lines" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_reservation_lines" ON "reservation_lines";
CREATE POLICY "tenant_ctx_reservation_lines" ON "reservation_lines"
  FOR ALL USING (
    EXISTS (
      SELECT 1
      FROM "reservations" r
      WHERE r.id = "reservation_lines"."reservation_id"
        AND r.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    )
  );

ALTER TABLE "integration_inbound_events" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_integration_inbound_events" ON "integration_inbound_events";
CREATE POLICY "tenant_ctx_integration_inbound_events" ON "integration_inbound_events"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "pos_connections" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_pos_connections" ON "pos_connections";
CREATE POLICY "tenant_ctx_pos_connections" ON "pos_connections"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "external_product_maps" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_external_product_maps" ON "external_product_maps";
CREATE POLICY "tenant_ctx_external_product_maps" ON "external_product_maps"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_idempotency_keys" ON "idempotency_keys";
CREATE POLICY "tenant_ctx_idempotency_keys" ON "idempotency_keys"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "outbound_messages" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_outbound_messages" ON "outbound_messages";
CREATE POLICY "tenant_ctx_outbound_messages" ON "outbound_messages"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "marketing_consents" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_marketing_consents" ON "marketing_consents";
CREATE POLICY "tenant_ctx_marketing_consents" ON "marketing_consents"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "tenant_memberships" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_tenant_memberships" ON "tenant_memberships";
CREATE POLICY "tenant_ctx_tenant_memberships" ON "tenant_memberships"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "audit_events" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_audit_events" ON "audit_events";
CREATE POLICY "tenant_ctx_audit_events" ON "audit_events"
  FOR ALL USING (
    "tenant_id" IS NULL
    OR "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "tenant_monthly_economics_snapshots" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_ctx_tenant_monthly_economics_snapshots" ON "tenant_monthly_economics_snapshots";
CREATE POLICY "tenant_ctx_tenant_monthly_economics_snapshots" ON "tenant_monthly_economics_snapshots"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "segment_definitions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_ctx_segment_definitions" ON "segment_definitions"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "campaigns" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_ctx_campaigns" ON "campaigns"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "knowledge_chunks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_ctx_knowledge_chunks" ON "knowledge_chunks"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "product_reviews" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_ctx_product_reviews" ON "product_reviews"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "loyalty_tiers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_ctx_loyalty_tiers" ON "loyalty_tiers"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "promo_evaluation_snapshots" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_ctx_promo_evaluation_snapshots" ON "promo_evaluation_snapshots"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "integration_dlq" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_ctx_integration_dlq" ON "integration_dlq"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );

ALTER TABLE "onboarding_progress" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_ctx_onboarding_progress" ON "onboarding_progress"
  FOR ALL USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
  );
