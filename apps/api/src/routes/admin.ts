import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import Stripe from "stripe";
import { assertTenantMembership, prisma } from "@orvia/db";
import { extractCatalogLinesFromDutchiePayload } from "../connectors/dutchie.js";
import { ingestCatalogLines } from "../services/dutchie-ingest.js";
import { markDutchieFailure, runDutchieCatalogSync } from "../services/dutchie-sync.js";

function internalSecretOk(req: { headers: Record<string, unknown> }): boolean {
  const want = process.env.ORVIA_INTERNAL_ADMIN_SECRET;
  const hdr = req.headers["x-internal-admin-secret"];
  const got = typeof hdr === "string" ? hdr : Array.isArray(hdr) ? hdr[0] : "";
  return !!want && got === want;
}

export const adminRoutes: FastifyPluginAsync = async (app) => {
  /** Internal Stripe subscription + rough MRR estimate (no dashboard required). */
  app.get("/api/v1/admin/stripe-summary", async (req, reply) => {
    if (!internalSecretOk(req)) return reply.code(403).send({ error: "forbidden" });

    const parsed = z.object({ tenantId: z.string().uuid() }).safeParse(req.query);
    if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

    const secret = process.env.STRIPE_SECRET_KEY;
    if (!secret) {
      return reply.code(501).send({
        error: "stripe_not_configured",
        hint: "Set STRIPE_SECRET_KEY for live subscription reads.",
      });
    }

    const stripe = new Stripe(secret);
    const tenant = await prisma.tenant.findUnique({
      where: { id: parsed.data.tenantId },
      select: {
        name: true,
        stripeCustomerId: true,
        stripeSubId: true,
        billingPlanKey: true,
        billingStatus: true,
      },
    });
    if (!tenant) return reply.code(404).send({ error: "not_found" });

    let subscriptionStatus: string | null = null;
    let mrrCentsEstimate: number | null = null;

    if (tenant.stripeSubId) {
      const sub = await stripe.subscriptions.retrieve(tenant.stripeSubId);
      subscriptionStatus = sub.status;
      let total = 0;
      for (const item of sub.items.data) {
        const price = item.price;
        if (!price?.recurring || price.unit_amount == null) continue;
        const unit = price.unit_amount;
        const qty = item.quantity ?? 1;
        const monthly =
          price.recurring.interval === "year"
            ? Math.round((unit * qty) / 12)
            : unit * qty;
        total += monthly;
      }
      mrrCentsEstimate = total;
    }

    return {
      tenant_id: parsed.data.tenantId,
      tenant_name: tenant.name,
      billing_plan_key: tenant.billingPlanKey,
      billing_status: tenant.billingStatus,
      stripe_customer_id: tenant.stripeCustomerId,
      stripe_subscription_id: tenant.stripeSubId,
      subscription_status: subscriptionStatus,
      mrr_cents_estimate: mrrCentsEstimate,
    };
  });

  app.get("/api/v1/admin/tenants", async (req, reply) => {
    if (!internalSecretOk(req)) return reply.code(403).send({ error: "forbidden" });

    const tenants = await prisma.tenant.findMany({
      take: 200,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        slug: true,
        name: true,
        billingStatus: true,
        billingPlanKey: true,
        stripeCustomerId: true,
        stripeSubId: true,
        createdAt: true,
      },
    });

    return { tenants };
  });

  /** Begin impersonation — requires fresh elevation ticket id (SOC2 evidence hook). */
  app.post("/api/v1/admin/impersonate", async (req, reply) => {
    if (!internalSecretOk(req)) return reply.code(403).send({ error: "forbidden" });

    const parsed = z
      .object({
        actorUserId: z.string().uuid(),
        targetUserId: z.string().uuid(),
        tenantId: z.string().uuid(),
        reasonTicketId: z.string().min(4),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

    await assertTenantMembership(parsed.data.targetUserId, parsed.data.tenantId);

    await prisma.internalElevationRequest.create({
      data: {
        requesterUserId: parsed.data.actorUserId,
        roleSnapshot: "internal_impersonate",
        approvedByUserId: parsed.data.actorUserId,
        expiresAt: new Date(Date.now() + 3600_000),
        reasonTicketId: parsed.data.reasonTicketId,
      },
    });

    const token = await reply.jwtSign({
      sub: parsed.data.targetUserId,
      tid: parsed.data.tenantId,
      role: "auditor_readonly",
      impersonation: true,
    });

    return { access_token: token, token_type: "Bearer" as const };
  });

  app.get("/api/v1/admin/integration-dlq", async (req, reply) => {
    if (!internalSecretOk(req)) return reply.code(403).send({ error: "forbidden" });

    const parsed = z
      .object({
        tenantId: z.string().uuid().optional(),
        take: z.coerce.number().int().min(1).max(200).optional(),
      })
      .safeParse(req.query);
    if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

    const rows = await prisma.integrationDlq.findMany({
      where: parsed.data.tenantId ? { tenantId: parsed.data.tenantId } : undefined,
      orderBy: { createdAt: "desc" },
      take: parsed.data.take ?? 100,
    });
    return { items: rows };
  });

  /** Replay DLQ payload through integration ingest (best-effort; deletes row on enqueue success). */
  app.post("/api/v1/admin/integration-dlq/:id/replay", async (req, reply) => {
    if (!internalSecretOk(req)) return reply.code(403).send({ error: "forbidden" });

    const id = z.object({ id: z.string().uuid() }).parse(req.params).id;
    const row = await prisma.integrationDlq.findUnique({ where: { id } });
    if (!row) return reply.code(404).send({ error: "not_found" });

    const payload = row.payloadJson as Record<string, unknown>;
    const lines =
      row.connector === "dutchie_plus"
        ? extractCatalogLinesFromDutchiePayload(payload)
        : [];

    const conn = await prisma.posConnection.findFirst({
      where: { tenantId: row.tenantId, connector: row.connector },
    });
    if (!conn) return reply.code(400).send({ error: "no_connector" });

    if (lines.length) {
      await ingestCatalogLines({
        tenantId: row.tenantId,
        posConnectionId: conn.id,
        items: lines,
      });
    }

    await prisma.integrationDlq.delete({ where: { id } });
    return { replayed: true, connector: row.connector, lines: lines.length };
  });

  /** Worker hook — poll Dutchie catalog for all active POS connections (internal secret). */
  app.post("/api/v1/admin/dutchie/poll-all", async (req, reply) => {
    if (!internalSecretOk(req)) return reply.code(403).send({ error: "forbidden" });

    const conns = await prisma.posConnection.findMany({
      where: { connector: "dutchie_plus", status: { in: ["active", "degraded"] } },
      take: 50,
    });

    const results: Array<{ connectionId: string; ok: boolean; error?: string }> = [];
    for (const c of conns) {
      try {
        await runDutchieCatalogSync({ tenantId: c.tenantId, posConnectionId: c.id });
        results.push({ connectionId: c.id, ok: true });
      } catch (e) {
        await markDutchieFailure(c.id);
        results.push({
          connectionId: c.id,
          ok: false,
          error: e instanceof Error ? e.message : "poll_failed",
        });
      }
    }

    return { polled: results.length, results };
  });
};
