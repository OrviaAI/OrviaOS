import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prisma } from "@orvia/db";
import { authUserId } from "../lib/request-auth.js";
import { READ_ALL_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

const activeTenantBody = z.object({
  tenantId: z.string().uuid(),
});

/** §B.5 tenant switch — persists TenantSession + audit trail. */
export const sessionRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/v1/session/active-tenant",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
    const parsed = activeTenantBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

    const userId = authUserId(req);
    const { tenantId } = parsed.data;

    const membership = await prisma.tenantMembership.findFirst({
      where: { userId, tenantId },
    });
    if (!membership) return reply.code(403).send({ error: "no_membership" });

    const trace = crypto.randomUUID();

    await prisma.$transaction([
      prisma.tenantSession.upsert({
        where: { userId },
        create: {
          userId,
          activeTenantId: tenantId,
          tenantSwitchTraceId: trace,
        },
        update: {
          activeTenantId: tenantId,
          switchedAt: new Date(),
          tenantSwitchTraceId: trace,
        },
      }),
      prisma.auditEvent.create({
        data: {
          tenantId,
          actorUserId: userId,
          action: "tenant.session.switch",
          payload: {
            active_tenant_id: tenantId,
            tenant_switch_trace_id: trace,
          },
        },
      }),
    ]);

    return { ok: true, tenant_switch_trace_id: trace };
  });
};
