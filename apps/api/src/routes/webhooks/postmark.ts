import type { FastifyPluginAsync } from "fastify";
import { prisma } from "@orvia/db";

/** Postmark bounce hook → marketing suppression (email channel). */
export const webhookPostmarkRoutes: FastifyPluginAsync = async (app) => {
  app.post("/webhooks/postmark/bounce", async (req, reply) => {
    const body = req.body as Record<string, unknown>;
    const email =
      typeof body.Email === "string"
        ? body.Email
        : typeof body.Recipient === "string"
          ? body.Recipient
          : "";
    const tenantHeader = req.headers["x-tenant-id"];
    const tenantId =
      typeof tenantHeader === "string"
        ? tenantHeader
        : typeof body.TenantId === "string"
          ? body.TenantId
          : "";
    if (!email || !tenantId) {
      return reply.code(400).send({ error: "missing_email_or_tenant" });
    }

    await prisma.marketingSuppression.upsert({
      where: {
        tenantId_channel_addressNormalized: {
          tenantId,
          channel: "email",
          addressNormalized: email.toLowerCase().trim(),
        },
      },
      create: {
        tenantId,
        channel: "email",
        addressNormalized: email.toLowerCase().trim(),
        reason: "postmark_bounce",
      },
      update: { reason: "postmark_bounce" },
    });

    return { ok: true };
  });
};
