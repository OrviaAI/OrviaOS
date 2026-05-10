import type { FastifyPluginAsync } from "fastify";
import type { Prisma } from "@orvia/db";
import { z } from "zod";
import { prisma } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { requireWritableBilling } from "../lib/billing.js";
import { FLOOR_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

export const coaReviewsRoutes: FastifyPluginAsync = async (app) => {
  app.patch(
    "/api/v1/batches/:batchId/coa",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const batchId = z.object({ batchId: z.string().uuid() }).parse(req.params).batchId;
      const parsed = z
        .object({
          coaDocumentKey: z.string().optional(),
          coaProviderRef: z.string().optional(),
          coaLabResultsJson: z.record(z.unknown()).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const batch = await prisma.batch.findFirst({
        where: { id: batchId, tenantId },
      });
      if (!batch) return reply.code(404).send({ error: "batch_not_found" });

      const data: Prisma.BatchUpdateInput = {};
      if (parsed.data.coaDocumentKey !== undefined)
        data.coaDocumentKey = parsed.data.coaDocumentKey;
      if (parsed.data.coaProviderRef !== undefined)
        data.coaProviderRef = parsed.data.coaProviderRef;
      if (parsed.data.coaLabResultsJson !== undefined)
        data.coaLabResultsJson = parsed.data.coaLabResultsJson as Prisma.InputJsonValue;
      if (parsed.data.coaProviderRef) data.coaVerifiedAt = new Date();

      await prisma.batch.update({
        where: { id: batchId },
        data,
      });
      return { ok: true };
    }
  );

  app.post(
    "/api/v1/reviews",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = z
        .object({
          skuId: z.string().uuid(),
          customerId: z.string().uuid().optional(),
          rating: z.number().int().min(1).max(5),
          body: z.string().optional(),
          verifiedPurchase: z.boolean().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const rev = await prisma.productReview.create({
        data: {
          tenantId,
          skuId: parsed.data.skuId,
          customerId: parsed.data.customerId,
          rating: parsed.data.rating,
          body: parsed.data.body,
          verifiedPurchase: parsed.data.verifiedPurchase ?? false,
          moderationStatus: "pending",
        },
      });
      return { id: rev.id };
    }
  );

  app.post(
    "/api/v1/reviews/:id/moderate",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const id = z.object({ id: z.string().uuid() }).parse(req.params).id;
      const parsed = z.object({ status: z.enum(["approved", "rejected"]) }).safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const u = await prisma.productReview.updateMany({
        where: { id, tenantId },
        data: { moderationStatus: parsed.data.status },
      });
      if (!u.count) return reply.code(404).send({ error: "not_found" });
      return { ok: true };
    }
  );
};
