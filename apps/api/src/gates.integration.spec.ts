import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { prisma } from "@orvia/db";
import { buildApp } from "./app.js";

/** Fastify inject tests against a real Postgres (CI + local `DATABASE_URL`). */
const run = !!process.env.DATABASE_URL;

describe.skipIf(!run)("Phase 1 API gates (inject + DB)", () => {
  let app: FastifyInstance;
  let tenantId: string;
  let userId: string;
  let token: string;
  let locationId: string;
  let packageId: string;
  let customerId: string;

  beforeAll(async () => {
    process.env.MARKETING_QUIET_START_HOUR = "0";
    process.env.MARKETING_QUIET_END_HOUR = "0";

    tenantId = randomUUID();
    userId = randomUUID();
    const slug = `gates-${tenantId.replace(/-/g, "").slice(0, 12)}`;

    await prisma.tenant.create({
      data: {
        id: tenantId,
        slug,
        name: "Gate Tenant",
        billingStatus: "active",
        billingPlanKey: "platform",
      },
    });

    await prisma.user.create({
      data: { id: userId, email: `${slug}@gates.example.test` },
    });

    await prisma.tenantMembership.create({
      data: { tenantId, userId, role: "owner" },
    });

    const loc = await prisma.location.create({
      data: { tenantId, name: "Main", timezone: "America/New_York" },
    });
    locationId = loc.id;

    const brand = await prisma.brand.create({
      data: { tenantId, name: "GateBrand" },
    });
    const pf = await prisma.productFamily.create({
      data: { tenantId, brandId: brand.id, name: "GatePF" },
    });
    const sku = await prisma.sku.create({
      data: {
        tenantId,
        productFamilyId: pf.id,
        title: "Gate Flower",
        pricingDefaultCents: 1000n,
        category: "flower",
      },
    });
    const batch = await prisma.batch.create({
      data: { tenantId, skuId: sku.id },
    });
    const pkg = await prisma.package.create({
      data: { tenantId, batchId: batch.id },
    });
    packageId = pkg.id;

    await prisma.inventoryPosition.create({
      data: {
        tenantId,
        locationId,
        packageId,
        quantityOnHandPos: 10,
        quantityReserved: 0,
        quantityPendingSale: 0,
      },
    });

    customerId = randomUUID();
    await prisma.customer.create({
      data: { id: customerId, tenantId },
    });

    await prisma.marketingConsent.create({
      data: {
        tenantId,
        customerId,
        channel: "sms",
        optedIn: true,
      },
    });
    await prisma.marketingConsent.create({
      data: {
        tenantId,
        customerId,
        channel: "email",
        optedIn: true,
      },
    });

    app = await buildApp({ logger: false });
    token = await app.jwt.sign({ sub: userId, tid: tenantId, role: "owner" });
  });

  afterAll(async () => {
    await app?.close();
    await prisma.tenant.deleteMany({ where: { id: tenantId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {});
  });

  it("POST /reservations/hold succeeds", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/reservations/hold",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        locationId,
        lines: [{ packageId, quantity: 1 }],
      },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { id?: string };
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("POST /marketing/send-sms queues after TCPA consent", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/marketing/send-sms",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        customerId,
        toE164: "+15551234567",
        body: "Phase 1 gate SMS",
        idempotencyKey: `gate-sms-${tenantId.slice(0, 8)}`,
      },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { outbound_id?: string };
    expect(body.outbound_id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("POST /promotions/evaluate persists promo snapshot", async () => {
    const cartKey = `gate-cart-${tenantId.slice(0, 8)}`;
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/promotions/evaluate",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        cartKey,
        celAstJson: { cel: true },
        contextJson: {},
      },
    });
    expect(res.statusCode).toBe(200);
    const snap = await prisma.promoEvaluationSnapshot.findUnique({
      where: { tenantId_cartKey: { tenantId, cartKey } },
    });
    expect(snap?.tenantId).toBe(tenantId);
  });

  it("POST /marketing/send-email returns 501 when Postmark is not configured", async () => {
    const hadToken = process.env.POSTMARK_SERVER_TOKEN;
    const hadFrom = process.env.POSTMARK_FROM_EMAIL;
    delete process.env.POSTMARK_SERVER_TOKEN;
    delete process.env.POSTMARK_FROM_EMAIL;
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/marketing/send-email",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        customerId,
        toEmail: "buyer@example.test",
        subject: "Gate",
        htmlBody: "<p>Hi</p>",
      },
    });
    if (hadToken !== undefined) process.env.POSTMARK_SERVER_TOKEN = hadToken;
    if (hadFrom !== undefined) process.env.POSTMARK_FROM_EMAIL = hadFrom;
    expect(res.statusCode).toBe(501);
  });

  it("POST /rag/query is 501 until Phase 2 flag is enabled", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/rag/query",
      headers: { authorization: `Bearer ${token}` },
      payload: { q: "test" },
    });
    expect(res.statusCode).toBe(501);
  });
});
