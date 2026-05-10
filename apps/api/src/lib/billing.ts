import type { FastifyReply } from "fastify";
import type { BillingStatus } from "@orvia/db";
import { assertBillingAllowsWrites, prisma } from "@orvia/db";
import {
  type FeatureKey,
  tenantHasFeature,
} from "./feature-gates.js";

export async function requireWritableBilling(
  reply: FastifyReply,
  tenantId: string
): Promise<{ billingStatus: BillingStatus } | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { billingStatus: true },
  });
  if (!tenant) {
    void reply.code(404).send({ error: "tenant_not_found" });
    return null;
  }
  try {
    assertBillingAllowsWrites(tenant.billingStatus);
  } catch {
    void reply.code(402).send({
      error: "billing_inactive",
      billing_status: tenant.billingStatus,
    });
    return null;
  }
  return tenant;
}

export async function requireEntitledFeature(
  reply: FastifyReply,
  tenantId: string,
  feature: FeatureKey
): Promise<boolean> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { billingPlanKey: true, billingStatus: true },
  });
  if (!tenant) {
    void reply.code(404).send({ error: "tenant_not_found" });
    return false;
  }
  if (!tenantHasFeature(tenant.billingPlanKey, tenant.billingStatus, feature)) {
    void reply.code(402).send({
      error: "feature_not_entitled",
      feature,
      billing_plan_key: tenant.billingPlanKey,
    });
    return false;
  }
  return true;
}
