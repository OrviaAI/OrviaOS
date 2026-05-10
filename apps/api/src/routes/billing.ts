import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import Stripe from "stripe";
import { prisma } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { BILLING_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY)
  : null;

export const billingRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/v1/billing/create-checkout-session",
    { preHandler: [app.authenticate, tenantRolesPreHandler(BILLING_ROLES)] },
    async (req, reply) => {
      if (!stripe) return reply.code(501).send({ error: "stripe_not_configured" });

      const tenantId = authTenantId(req);
      const parsed = z
        .object({
          priceId: z.string().min(1),
          successUrl: z.string().url(),
          cancelUrl: z.string().url(),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      let tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant) return reply.code(404).send({ error: "tenant_not_found" });

      if (!tenant.stripeCustomerId) {
        const customer = await stripe.customers.create({
          metadata: { tenant_id: tenantId },
          name: tenant.name,
        });
        tenant = await prisma.tenant.update({
          where: { id: tenantId },
          data: { stripeCustomerId: customer.id },
        });
      }

      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer: tenant.stripeCustomerId!,
        line_items: [{ price: parsed.data.priceId, quantity: 1 }],
        success_url: parsed.data.successUrl,
        cancel_url: parsed.data.cancelUrl,
        metadata: { tenant_id: tenantId },
        subscription_data: {
          metadata: { tenant_id: tenantId },
        },
      });

      return { url: session.url, id: session.id };
    }
  );

  /** One-time implementation / onboarding fee (records via `checkout.session.completed` webhook). */
  app.post(
    "/api/v1/billing/create-implementation-fee-session",
    { preHandler: [app.authenticate, tenantRolesPreHandler(BILLING_ROLES)] },
    async (req, reply) => {
      if (!stripe) return reply.code(501).send({ error: "stripe_not_configured" });

      const tenantId = authTenantId(req);
      const parsed = z
        .object({
          priceId: z.string().min(1),
          successUrl: z.string().url(),
          cancelUrl: z.string().url(),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      let tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant) return reply.code(404).send({ error: "tenant_not_found" });

      if (!tenant.stripeCustomerId) {
        const customer = await stripe.customers.create({
          metadata: { tenant_id: tenantId },
          name: tenant.name,
        });
        tenant = await prisma.tenant.update({
          where: { id: tenantId },
          data: { stripeCustomerId: customer.id },
        });
      }

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer: tenant.stripeCustomerId!,
        line_items: [{ price: parsed.data.priceId, quantity: 1 }],
        success_url: parsed.data.successUrl,
        cancel_url: parsed.data.cancelUrl,
        metadata: {
          tenant_id: tenantId,
          checkout_kind: "implementation_fee",
        },
      });

      return { url: session.url, id: session.id };
    }
  );

  app.post(
    "/api/v1/billing/create-portal-session",
    { preHandler: [app.authenticate, tenantRolesPreHandler(BILLING_ROLES)] },
    async (req, reply) => {
      if (!stripe) return reply.code(501).send({ error: "stripe_not_configured" });
      const tenantId = authTenantId(req);
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant?.stripeCustomerId) {
        return reply.code(400).send({ error: "no_stripe_customer" });
      }
      const parsed = z.object({ returnUrl: z.string().url() }).safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const session = await stripe.billingPortal.sessions.create({
        customer: tenant.stripeCustomerId,
        return_url: parsed.data.returnUrl,
      });
      return { url: session.url };
    }
  );

  /** Current tenant billing row — for dashboards and feature gating UX (no Stripe round-trip). */
  app.get(
    "/api/v1/billing/status",
    { preHandler: [app.authenticate, tenantRolesPreHandler(BILLING_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const t = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          billingStatus: true,
          billingPlanKey: true,
          stripeCustomerId: true,
          stripeSubId: true,
          billingMetadata: true,
        },
      });
      if (!t) return reply.code(404).send({ error: "tenant_not_found" });

      return {
        billing_status: t.billingStatus,
        billing_plan_key: t.billingPlanKey,
        stripe_customer_id: t.stripeCustomerId,
        stripe_subscription_id: t.stripeSubId,
        billing_metadata: t.billingMetadata,
      };
    }
  );
};
