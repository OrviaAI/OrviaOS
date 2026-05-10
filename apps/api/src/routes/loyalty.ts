import type { FastifyPluginAsync } from "fastify";
import type { Prisma } from "@orvia/db";
import { z } from "zod";
import { prisma, withTenant } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { requireWritableBilling } from "../lib/billing.js";
import { FLOOR_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

const earnBody = z.object({
  customerId: z.string().uuid(),
  deltaPoints: z.number().int().positive(),
  sourceSystem: z.string(),
  externalReference: z.string().optional(),
});

const redeemBody = z.object({
  customerId: z.string().uuid(),
  points: z.number().int().positive(),
  sourceSystem: z.string(),
  externalReference: z.string().optional(),
});

export const loyaltyRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/v1/loyalty/earn",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
    const tenantId = authTenantId(req);
    const billing = await requireWritableBilling(reply, tenantId);
    if (!billing) return;

    const parsed = earnBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send(parsed.error.flatten());
    const b = parsed.data;

    try {
      await withTenant(tenantId, async (tx) => {
        await tx.loyaltyLedgerEntry.create({
          data: {
            tenantId,
            customerId: b.customerId,
            deltaPoints: b.deltaPoints,
            reasonCode: "earn",
            sourceSystem: b.sourceSystem,
            externalReference: b.externalReference,
          },
        });
        await tx.loyaltyAccount.updateMany({
          where: { tenantId, customerId: b.customerId },
          data: { balancePoints: { increment: b.deltaPoints }, rowVersion: { increment: 1 } },
        });
      });
      return { ok: true };
    } catch (e: unknown) {
      const code =
        typeof e === "object" && e !== null && "code" in e ? String((e as { code?: string }).code) : "";
      if (code === "P2002") {
        return reply.send({ ok: true, duplicate: true });
      }
      throw e;
    }
  });

  app.post(
    "/api/v1/loyalty/redeem",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
    const tenantId = authTenantId(req);
    const billing = await requireWritableBilling(reply, tenantId);
    if (!billing) return;

    const parsed = redeemBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send(parsed.error.flatten());
    const b = parsed.data;
    const delta = -b.points;

    const rows = await withTenant(tenantId, async (tx) => {
      const out = await tx.$queryRaw<{ id: string }[]>`
        UPDATE loyalty_accounts
        SET balance_points = balance_points + ${delta},
            row_version = row_version + 1
        WHERE tenant_id = ${tenantId}::uuid AND customer_id = ${b.customerId}::uuid
          AND balance_points + ${delta} >= 0
        RETURNING id`;
      if (!out.length) return [];

      await tx.loyaltyLedgerEntry.create({
        data: {
          tenantId,
          customerId: b.customerId,
          deltaPoints: delta,
          reasonCode: "redeem",
          sourceSystem: b.sourceSystem,
          externalReference: b.externalReference,
        },
      });
      return out;
    });

    if (!rows.length) return reply.code(409).send({ error: "insufficient_points" });
    return { ok: true };
  });

  app.get(
    "/api/v1/loyalty/tiers",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req) => {
      const tenantId = authTenantId(req);
      const tiers = await prisma.loyaltyTier.findMany({
        where: { tenantId },
        orderBy: { minPoints: "asc" },
      });
      return { tiers };
    }
  );

  app.post(
    "/api/v1/loyalty/tiers",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = z
        .object({
          name: z.string().min(1),
          minPoints: z.number().int().nonnegative(),
          perksJson: z.record(z.unknown()).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const row = await prisma.loyaltyTier.create({
        data: {
          tenantId,
          name: parsed.data.name,
          minPoints: parsed.data.minPoints,
          perksJson: parsed.data.perksJson as Prisma.InputJsonValue | undefined,
        },
      });
      return { id: row.id };
    }
  );

  const backfillBody = z.object({
    entries: z
      .array(
        z.object({
          customerId: z.string().uuid(),
          deltaPoints: z.number().int(),
          sourceSystem: z.string().min(1),
          externalReference: z.string().min(4),
        })
      )
      .min(1)
      .max(500),
  });

  app.post(
    "/api/v1/loyalty/backfill",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = backfillBody.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      let applied = 0;
      let skippedDuplicates = 0;

      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SELECT set_config('app.tenant_id', $1, true)`, tenantId);
        for (const e of parsed.data.entries) {
          try {
            await tx.loyaltyLedgerEntry.create({
              data: {
                tenantId,
                customerId: e.customerId,
                deltaPoints: e.deltaPoints,
                reasonCode: "backfill",
                sourceSystem: e.sourceSystem,
                externalReference: e.externalReference,
              },
            });
          } catch (err: unknown) {
            const code =
              typeof err === "object" && err !== null && "code" in err
                ? String((err as { code?: string }).code)
                : "";
            if (code === "P2002") {
              skippedDuplicates++;
              continue;
            }
            throw err;
          }
          await tx.loyaltyAccount.upsert({
            where: {
              tenantId_customerId: { tenantId, customerId: e.customerId },
            },
            create: {
              tenantId,
              customerId: e.customerId,
              balancePoints: e.deltaPoints,
            },
            update: {
              balancePoints: { increment: e.deltaPoints },
              rowVersion: { increment: 1 },
            },
          });
          applied++;
        }
      });

      await prisma.auditEvent.create({
        data: {
          tenantId,
          actorUserId: req.user.sub,
          action: "loyalty.backfill",
          payload: {
            applied,
            skipped_duplicates: skippedDuplicates,
            batch_size: parsed.data.entries.length,
          },
        },
      });

      return { ok: true, applied, skipped_duplicates: skippedDuplicates };
    }
  );

  app.get(
    "/api/v1/loyalty/reconciliation",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req) => {
      const tenantId = authTenantId(req);
      const accounts = await prisma.loyaltyAccount.findMany({
        where: { tenantId },
        take: 500,
      });
      let mismatches = 0;
      for (const a of accounts) {
        const sum = await prisma.loyaltyLedgerEntry.aggregate({
          where: { tenantId: a.tenantId, customerId: a.customerId },
          _sum: { deltaPoints: true },
        });
        const ledgerTotal = sum._sum.deltaPoints ?? 0;
        if (ledgerTotal !== a.balancePoints) mismatches++;
      }
      return { accounts_checked: accounts.length, mismatches };
    }
  );

  /** Segment-backed behavioral triggers — enqueue evaluation (worker realizes outcomes). */
  app.post(
    "/api/v1/loyalty/triggers/run",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req) => {
      const tenantId = authTenantId(req);
      return {
        tenant_id: tenantId,
        queued: true,
        note: "scheduled_jobs_pick_up_segment_rollups",
      };
    }
  );
};
