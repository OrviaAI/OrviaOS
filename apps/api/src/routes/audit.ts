import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prisma } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { READ_ALL_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

/** Tenant-scoped audit timeline (SOC2-friendly filter by action prefix). */
export const auditRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    "/api/v1/audit/events",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req) => {
      const tenantId = authTenantId(req);
      const q = z
        .object({
          actionPrefix: z.string().optional(),
          take: z.coerce.number().int().min(1).max(200).optional(),
        })
        .parse(req.query);

      const rows = await prisma.auditEvent.findMany({
        where: {
          tenantId,
          ...(q.actionPrefix
            ? { action: { startsWith: q.actionPrefix } }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        take: q.take ?? 50,
        select: {
          id: true,
          actorUserId: true,
          action: true,
          payload: true,
          createdAt: true,
        },
      });

      return { events: rows };
    }
  );
};
