import type { FastifyPluginAsync } from "fastify";
import type { Prisma } from "@orvia/db";
import { z } from "zod";
import { prisma } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { requireEntitledFeature, requireWritableBilling } from "../lib/billing.js";
import { CONNECTOR_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";
import { sealPosAuthJson } from "@orvia/shared";
import { markDutchieFailure, runDutchieCatalogSync } from "../services/dutchie-sync.js";

export const connectorRoutes: FastifyPluginAsync = async (app) => {
  app.put(
    "/api/v1/connectors/dutchie/credentials",
    { preHandler: [app.authenticate, tenantRolesPreHandler(CONNECTOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;
      if (!(await requireEntitledFeature(reply, tenantId, "pos_sync"))) return;

      const parsed = z
        .object({
          apiKey: z.string().min(4).optional(),
          refreshToken: z.string().min(4).optional(),
          webhookSecret: z.string().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const conn = await prisma.posConnection.findFirst({
        where: { tenantId, connector: "dutchie_plus" },
      });
      const base = (conn?.authJson as Record<string, unknown> | undefined) ?? {};
      const merged = sealPosAuthJson({
        ...base,
        ...parsed.data,
      });

      const authJson = merged as Prisma.InputJsonValue;
      if (conn) {
        await prisma.posConnection.update({
          where: { id: conn.id },
          data: { authJson, status: "active" },
        });
      } else {
        await prisma.posConnection.create({
          data: {
            tenantId,
            connector: "dutchie_plus",
            authJson,
            status: "active",
          },
        });
      }

      return { ok: true };
    }
  );

  app.post(
    "/api/v1/connectors/dutchie/sync-catalog",
    { preHandler: [app.authenticate, tenantRolesPreHandler(CONNECTOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;
      if (!(await requireEntitledFeature(reply, tenantId, "pos_sync"))) return;

      const conn = await prisma.posConnection.findFirst({
        where: { tenantId, connector: "dutchie_plus" },
      });
      if (!conn) return reply.code(404).send({ error: "no_connector" });

      try {
        const out = await runDutchieCatalogSync({
          tenantId,
          posConnectionId: conn.id,
        });

        return {
          items: out.items,
          mapped: out.mapped,
          conflicts: out.conflicts,
          connector_status: "active",
        };
      } catch (e: unknown) {
        const code =
          typeof e === "object" && e !== null && "code" in e
            ? String((e as { code?: string }).code)
            : "";
        if (code === "CONNECTOR_PAUSED") {
          return reply.code(409).send({
            error: "connector_paused",
            hint: "Circuit breaker paused this connector after repeated failures. POST /api/v1/connectors/dutchie/resume after fixing credentials.",
          });
        }
        await markDutchieFailure(conn.id);
        throw e;
      }
    }
  );

  /** Clear circuit-breaker pause and failure streak (OAuth/key fixed upstream). */
  app.post(
    "/api/v1/connectors/dutchie/resume",
    { preHandler: [app.authenticate, tenantRolesPreHandler(CONNECTOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;
      if (!(await requireEntitledFeature(reply, tenantId, "pos_sync"))) return;

      const conn = await prisma.posConnection.findFirst({
        where: { tenantId, connector: "dutchie_plus" },
      });
      if (!conn) return reply.code(404).send({ error: "no_connector" });

      const prev =
        conn.healthJson && typeof conn.healthJson === "object"
          ? ({ ...(conn.healthJson as Record<string, unknown>) } as Record<string, unknown>)
          : {};
      delete prev.circuit_paused_at;
      delete prev.circuit_reason;

      await prisma.posConnection.update({
        where: { id: conn.id },
        data: {
          status: "active",
          consecutiveFailures: 0,
          lastErrorAt: null,
          healthJson: prev as Prisma.InputJsonValue,
        },
      });

      return { ok: true, status: "active" as const };
    }
  );

  app.get(
    "/api/v1/connectors/health",
    { preHandler: [app.authenticate, tenantRolesPreHandler(CONNECTOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      if (!(await requireEntitledFeature(reply, tenantId, "pos_sync"))) return;

      const connections = await prisma.posConnection.findMany({
        where: { tenantId },
        select: {
          id: true,
          connector: true,
          status: true,
          lastSyncAt: true,
          lastErrorAt: true,
          consecutiveFailures: true,
          healthJson: true,
        },
      });

      const since = new Date(Date.now() - 24 * 3600 * 1000);
      const dlqDepth = await prisma.integrationDlq.count({
        where: {
          tenantId,
          createdAt: { gte: since },
        },
      });

      const recentFailures = connections.reduce(
        (n, c) => n + (c.lastErrorAt && c.lastErrorAt >= since ? 1 : 0),
        0
      );

      return {
        connections,
        dlq_depth_24h: dlqDepth,
        connector_error_touchpoints_24h: recentFailures,
      };
    }
  );
};
