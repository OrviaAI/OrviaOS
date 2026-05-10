import type { FastifyPluginAsync } from "fastify";
import type { Prisma } from "@orvia/db";
import { z } from "zod";
import { prisma } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import {
  requireEntitledFeature,
  requireWritableBilling,
} from "../lib/billing.js";
import {
  MARKETING_ROLES,
  READ_ALL_ROLES,
  tenantRolesPreHandler,
} from "../lib/rbac.js";
import { isMarketingQuietHours } from "../lib/marketing-quiet.js";
import { enqueueOutboundSms } from "../services/sms-outbound.js";
import { sendPostmarkTransactional } from "../services/postmark-email.js";

export const marketingRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/v1/marketing/segments",
    { preHandler: [app.authenticate, tenantRolesPreHandler(MARKETING_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = z
        .object({
          name: z.string().min(1),
          dslJson: z.record(z.unknown()),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const seg = await prisma.segmentDefinition.create({
        data: {
          tenantId,
          name: parsed.data.name,
          dslJson: parsed.data.dslJson as Prisma.InputJsonValue,
        },
      });
      return { id: seg.id };
    }
  );

  app.post(
    "/api/v1/marketing/campaigns",
    { preHandler: [app.authenticate, tenantRolesPreHandler(MARKETING_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = z
        .object({
          name: z.string().min(1),
          channel: z.enum(["sms", "email"]),
          segmentId: z.string().uuid().optional(),
          templateBody: z.string().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const c = await prisma.campaign.create({
        data: {
          tenantId,
          name: parsed.data.name,
          channel: parsed.data.channel,
          segmentId: parsed.data.segmentId,
          templateBody: parsed.data.templateBody,
          status: "draft",
        },
      });
      return { id: c.id };
    }
  );

  app.post(
    "/api/v1/marketing/consent",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const parsed = z
        .object({
          customerId: z.string().uuid(),
          channel: z.enum(["sms", "email"]),
          optedIn: z.boolean(),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      await prisma.marketingConsent.create({
        data: {
          tenantId,
          customerId: parsed.data.customerId,
          channel: parsed.data.channel,
          optedIn: parsed.data.optedIn,
        },
      });
      return { ok: true };
    }
  );

  /** Queue outbound SMS with TCPA consent enforced at send-time (§N.4). */
  app.post(
    "/api/v1/marketing/send-sms",
    { preHandler: [app.authenticate, tenantRolesPreHandler(MARKETING_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;
      if (!(await requireEntitledFeature(reply, tenantId, "marketing_send"))) return;

      const parsed = z
        .object({
          customerId: z.string().uuid(),
          toE164: z.string().regex(/^\+[1-9]\d{6,14}$/),
          body: z.string().min(1).max(1400),
          idempotencyKey: z.string().min(8),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const consent = await prisma.marketingConsent.findFirst({
        where: {
          tenantId,
          customerId: parsed.data.customerId,
          channel: "sms",
          optedIn: true,
        },
      });
      if (!consent) {
        return reply.code(403).send({ error: "tcpa_consent_required" });
      }

      const suppressed = await prisma.marketingSuppression.findFirst({
        where: {
          tenantId,
          channel: "sms",
          addressNormalized: parsed.data.toE164,
        },
      });
      if (suppressed) {
        return reply.code(403).send({ error: "suppressed", reason: suppressed.reason });
      }

      const loc = await prisma.location.findFirst({
        where: { tenantId },
        select: { timezone: true },
      });
      const tz = loc?.timezone ?? "America/New_York";
      if (isMarketingQuietHours(new Date(), tz)) {
        return reply.code(429).send({ error: "quiet_hours", timezone: tz });
      }

      const out = await enqueueOutboundSms({
        tenantId,
        toE164: parsed.data.toE164,
        body: parsed.data.body,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return { outbound_id: out.outboundId };
    }
  );

  /** Postmark transactional email (MVP) — consent + suppression enforced; requires env tokens. */
  app.post(
    "/api/v1/marketing/send-email",
    { preHandler: [app.authenticate, tenantRolesPreHandler(MARKETING_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;
      if (!(await requireEntitledFeature(reply, tenantId, "marketing_send"))) return;

      const parsed = z
        .object({
          customerId: z.string().uuid(),
          toEmail: z.string().email(),
          subject: z.string().min(1).max(200),
          htmlBody: z.string().min(1).max(50_000),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const consent = await prisma.marketingConsent.findFirst({
        where: {
          tenantId,
          customerId: parsed.data.customerId,
          channel: "email",
          optedIn: true,
        },
      });
      if (!consent) {
        return reply.code(403).send({ error: "email_consent_required" });
      }

      const suppressed = await prisma.marketingSuppression.findFirst({
        where: {
          tenantId,
          channel: "email",
          addressNormalized: parsed.data.toEmail.toLowerCase().trim(),
        },
      });
      if (suppressed) {
        return reply.code(403).send({ error: "suppressed", reason: suppressed.reason });
      }

      const sent = await sendPostmarkTransactional({
        to: parsed.data.toEmail,
        subject: parsed.data.subject,
        htmlBody: parsed.data.htmlBody,
      });

      if (!sent.ok && sent.errorCode === "postmark_not_configured") {
        return reply.code(501).send({
          error: "postmark_not_configured",
          hint: "Set POSTMARK_SERVER_TOKEN and POSTMARK_FROM_EMAIL",
        });
      }
      if (!sent.ok) {
        return reply.code(502).send({ error: "postmark_send_failed", detail: sent.message });
      }

      await prisma.auditEvent.create({
        data: {
          tenantId,
          actorUserId: req.user.sub,
          action: "marketing.email_sent",
          payload: {
            customer_id: parsed.data.customerId,
            to_domain: parsed.data.toEmail.split("@")[1] ?? "",
          },
        },
      });

      return { ok: true };
    }
  );

  app.post(
    "/api/v1/marketing/suppressions",
    { preHandler: [app.authenticate, tenantRolesPreHandler(MARKETING_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const parsed = z
        .object({
          channel: z.enum(["sms", "email"]),
          addressNormalized: z.string().min(3),
          reason: z.string().min(1),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      await prisma.marketingSuppression.create({
        data: {
          tenantId,
          channel: parsed.data.channel,
          addressNormalized: parsed.data.addressNormalized.toLowerCase().trim(),
          reason: parsed.data.reason,
        },
      });
      return { ok: true };
    }
  );
};
