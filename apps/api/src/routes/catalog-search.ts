import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { asTenantId, createSearchDepsFromEnv, searchProducts } from "@orvia/search";
import { prisma } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { READ_ALL_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";
import { computeSkuSellableUnits } from "../services/ats.js";

export const catalogSearchRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    "/api/v1/catalog/search",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const parsed = z.object({ q: z.string().min(1) }).safeParse(req.query);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      try {
        const deps = createSearchDepsFromEnv();
        const result = await searchProducts(asTenantId(tenantId), parsed.data.q, deps);
        return { hits: result };
      } catch (e) {
        app.log.warn(e, "meilisearch_unavailable");
        return reply.code(503).send({ error: "search_backend_unavailable" });
      }
    }
  );

  /** ATS-style read model — sums batch-derived availability heuristic for widgets. */
  app.get(
    "/api/v1/catalog/ats/:skuId",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const skuId = z.object({ skuId: z.string().uuid() }).parse(req.params).skuId;
      const sku = await prisma.sku.findFirst({
        where: { id: skuId, tenantId },
      });
      if (!sku) return reply.code(404).send({ error: "sku_not_found" });

      const sellable = await computeSkuSellableUnits(prisma, tenantId, skuId);
      return {
        sku_id: skuId,
        title: sku.title,
        sellable_units: sellable,
        method: "inventory_positions_net_of_reserve_and_pending",
      };
    }
  );
};
