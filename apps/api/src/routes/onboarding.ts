import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prisma } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { READ_ALL_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

const defaultSteps = () => ({
  stripe_checkout: false,
  pos_connected: false,
  customer_import: false,
  branding: false,
  go_live_ack: false,
});

export const onboardingRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    "/api/v1/onboarding/progress",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req) => {
      const tenantId = authTenantId(req);
      const row = await prisma.onboardingProgress.findUnique({
        where: { tenantId },
      });
      const steps = (row?.stepsJson as Record<string, boolean> | undefined) ?? defaultSteps();
      return { steps: { ...defaultSteps(), ...steps }, updated_at: row?.updatedAt };
    }
  );

  app.put(
    "/api/v1/onboarding/progress",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const parsed = z
        .object({
          steps: z.record(z.boolean()),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const merged = { ...defaultSteps(), ...parsed.data.steps };

      await prisma.onboardingProgress.upsert({
        where: { tenantId },
        create: {
          tenantId,
          stepsJson: merged,
        },
        update: {
          stepsJson: merged,
        },
      });

      return { ok: true, steps: merged };
    }
  );

  app.get(
    "/api/v1/onboarding/verification",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req) => {
      const tenantId = authTenantId(req);
      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          stripeCustomerId: true,
          billingPlanKey: true,
        },
      });
      const pos = await prisma.posConnection.findFirst({ where: { tenantId } });
      const customers = await prisma.customer.count({
        where: { tenantId, deletedAt: null },
      });
      const checks = {
        stripe_linked: !!tenant?.stripeCustomerId,
        plan_selected: !!tenant?.billingPlanKey,
        pos_connected: !!pos,
        customers_present: customers > 0,
      };
      const gates_ok = Object.values(checks).every(Boolean);
      return { checks, gates_ok };
    }
  );
};
