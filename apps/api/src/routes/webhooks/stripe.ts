import type { FastifyPluginAsync } from "fastify";
import Stripe from "stripe";
import rawBody from "fastify-raw-body";
import { prisma } from "@orvia/db";
import { resolveBillingPlanKeyFromStripePriceIds } from "../../lib/feature-gates.js";

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY)
  : null;

async function tenantIdFromStripeCustomer(customerId: string | undefined): Promise<string | null> {
  if (!customerId) return null;
  const row = await prisma.tenant.findFirst({
    where: { stripeCustomerId: customerId },
    select: { id: true },
  });
  return row?.id ?? null;
}

async function resolveTenantIdFromSubscription(sub: Stripe.Subscription): Promise<string | null> {
  const meta = sub.metadata?.tenant_id;
  if (typeof meta === "string" && meta.length > 0) return meta;
  if (typeof sub.customer === "string") {
    const tid = await tenantIdFromStripeCustomer(sub.customer);
    if (tid) return tid;
  }
  const bySub = await prisma.tenant.findFirst({
    where: { stripeSubId: sub.id },
    select: { id: true },
  });
  return bySub?.id ?? null;
}

async function resolveTenantIdFromInvoice(inv: Stripe.Invoice): Promise<string | null> {
  const meta = inv.metadata?.tenant_id;
  if (typeof meta === "string" && meta.length > 0) return meta;
  if (typeof inv.customer === "string") {
    return tenantIdFromStripeCustomer(inv.customer);
  }
  return null;
}

/** Stripe amounts are cents; economics snapshots store USD × 1e6 micro-dollars (same convention as existing SMS logic). */
function centsToUsdMicros(cents: number): bigint {
  return BigInt(cents) * 10000n;
}

/** invoice.paid — metered SMS lines + net subscription cash (avoids double-counting SMS line amounts in net). */
async function applyInvoicePaidEconomics(inv: Stripe.Invoice): Promise<void> {
  const tenantId = await resolveTenantIdFromInvoice(inv);
  if (!tenantId || inv.status !== "paid" || inv.period_start == null) return;

  const periodStart = new Date(inv.period_start * 1000);
  periodStart.setUTCDate(1);
  periodStart.setUTCHours(0, 0, 0, 0);

  let smsMicros = 0n;
  for (const line of inv.lines?.data ?? []) {
    const desc = (line.description ?? "").toLowerCase();
    if (desc.includes("sms") || line.metadata?.usage_type === "sms_segments") {
      smsMicros += BigInt(line.amount ?? 0) * 10000n;
    }
  }

  const grossMicros = centsToUsdMicros(inv.amount_paid ?? 0);
  const netPlatformMicros = grossMicros >= smsMicros ? grossMicros - smsMicros : 0n;

  const hasSms = smsMicros > 0n;
  const hasNet = netPlatformMicros > 0n;
  if (!hasSms && !hasNet) return;

  await prisma.tenantMonthlyEconomicsSnapshot.upsert({
    where: {
      tenantId_periodStart: { tenantId, periodStart },
    },
    create: {
      tenantId,
      periodStart,
      smsUsdMicros: smsMicros,
      stripeNetUsdMicros: netPlatformMicros,
    },
    update: {
      ...(hasSms ? { smsUsdMicros: { increment: smsMicros } } : {}),
      ...(hasNet ? { stripeNetUsdMicros: { increment: netPlatformMicros } } : {}),
    },
  });
}

/** Stripe webhooks — subscription lifecycle → Tenant billing fields. Raw body required for signature verification. */
export const webhookStripeRoutes: FastifyPluginAsync = async (app) => {
  await app.register(rawBody, {
    field: "rawBody",
    global: false,
    encoding: false,
    runFirst: true,
  });

  app.post(
    "/webhooks/stripe",
    {
      config: {
        rawBody: true,
      },
    },
    async (req, reply) => {
      if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
        return reply.code(501).send({ error: "stripe_not_configured" });
      }

      const sig = req.headers["stripe-signature"];
      if (typeof sig !== "string") return reply.code(400).send({ error: "missing_signature" });

      const rawBodyBuf = (req as unknown as { rawBody?: Buffer }).rawBody;
      if (!rawBodyBuf || !Buffer.isBuffer(rawBodyBuf)) {
        return reply.code(400).send({ error: "missing_raw_body" });
      }

      let event: Stripe.Event;
      try {
        event = stripe.webhooks.constructEvent(
          rawBodyBuf,
          sig,
          process.env.STRIPE_WEBHOOK_SECRET
        );
      } catch {
        return reply.code(400).send({ error: "bad_signature" });
      }

      if (
        event.type === "customer.subscription.updated" ||
        event.type === "customer.subscription.created"
      ) {
        const sub = event.data.object as Stripe.Subscription;
        const tenantId = await resolveTenantIdFromSubscription(sub);
        if (tenantId) {
          const priceIds = sub.items.data.map((i) => i.price?.id).filter(Boolean) as string[];
          const planKey = resolveBillingPlanKeyFromStripePriceIds(priceIds);

          await prisma.tenant.updateMany({
            where: { id: tenantId },
            data: {
              stripeSubId: sub.id,
              billingPlanKey: planKey ?? undefined,
              billingStatus:
                sub.status === "active"
                  ? "active"
                  : sub.status === "trialing"
                    ? "trialing"
                    : sub.status === "past_due"
                      ? "past_due"
                      : "canceled",
            },
          });
        }
      }

      if (event.type === "customer.subscription.deleted") {
        const sub = event.data.object as Stripe.Subscription;
        const tenantId = await resolveTenantIdFromSubscription(sub);
        if (tenantId) {
          await prisma.tenant.updateMany({
            where: { id: tenantId },
            data: {
              billingStatus: "canceled",
              stripeSubId: null,
              billingPlanKey: null,
            },
          });
        }
      }

      if (event.type === "checkout.session.completed") {
        const sess = event.data.object as Stripe.Checkout.Session;
        const tenantId =
          typeof sess.metadata?.tenant_id === "string" ? sess.metadata.tenant_id : undefined;
        if (tenantId) {
          if (sess.mode === "subscription" && typeof sess.subscription === "string") {
            await prisma.tenant.updateMany({
              where: { id: tenantId },
              data: { stripeSubId: sess.subscription },
            });
          }
          if (sess.metadata?.checkout_kind === "implementation_fee") {
            const tenant = await prisma.tenant.findUnique({
              where: { id: tenantId },
              select: { billingMetadata: true },
            });
            const prev =
              tenant?.billingMetadata && typeof tenant.billingMetadata === "object"
                ? ({ ...(tenant.billingMetadata as Record<string, unknown>) } as Record<string, unknown>)
                : {};
            await prisma.tenant.updateMany({
              where: { id: tenantId },
              data: {
                billingMetadata: {
                  ...prev,
                  implementation_fee_checkout_session: sess.id,
                  implementation_fee_paid_at: new Date().toISOString(),
                } as object,
              },
            });
          }
        }
      }

      if (event.type === "invoice.paid") {
        const inv = event.data.object as Stripe.Invoice;
        await applyInvoicePaidEconomics(inv);
      }

      return { received: true };
    }
  );
};
