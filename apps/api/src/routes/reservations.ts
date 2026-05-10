import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prisma, withTenant } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { requireWritableBilling } from "../lib/billing.js";
import { FLOOR_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

const holdBody = z.object({
  locationId: z.string().uuid(),
  customerId: z.string().uuid().optional(),
  lines: z
    .array(
      z.object({
        packageId: z.string().uuid(),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

const ttlMs =
  Number(process.env.RESERVATION_HOLD_TTL_MIN ?? 30) * 60_000;

export const reservationRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/v1/reservations/hold",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = holdBody.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());
      const { locationId, lines, customerId } = parsed.data;

      try {
        const resv = await withTenant(tenantId, async (tx) => {
          const holdUntil = new Date(Date.now() + ttlMs);
          const queueCount = await tx.reservation.count({
            where: { tenantId, locationId, status: "held" },
          });

          const created = await tx.reservation.create({
            data: {
              tenantId,
              locationId,
              customerId,
              status: "held",
              holdUntil,
              pickupQueuePosition: queueCount + 1,
              lines: {
                create: lines.map((l) => ({
                  packageId: l.packageId,
                  quantity: l.quantity,
                })),
              },
            },
          });

          for (const line of lines) {
            const rows = await tx.$queryRaw<{ id: string }[]>`
              UPDATE inventory_positions
              SET quantity_reserved = quantity_reserved + ${line.quantity},
                  pos_snapshot_at = now(),
                  row_version = row_version + 1
              WHERE tenant_id = ${tenantId}::uuid
                AND location_id = ${locationId}::uuid
                AND package_id = ${line.packageId}::uuid
                AND quantity_on_hand_pos - quantity_reserved - quantity_pending_sale >= ${line.quantity}
              RETURNING id`;
            if (!rows.length) {
              throw new Error("INSUFFICIENT_STOCK");
            }
          }

          return created;
        });

        return { id: resv.id, hold_until: resv.holdUntil.toISOString() };
      } catch (e) {
        if (e instanceof Error && e.message === "INSUFFICIENT_STOCK") {
          return reply.code(409).send({ code: "INSUFFICIENT_STOCK" });
        }
        throw e;
      }
    }
  );

  app.get(
    "/api/v1/reservations/pickup-queue",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const q = z.object({ locationId: z.string().uuid() }).parse(req.query);

      const rows = await prisma.reservation.findMany({
        where: {
          tenantId,
          locationId: q.locationId,
          status: { in: ["held", "claimed"] },
        },
        orderBy: [{ pickupQueuePosition: "asc" }, { createdAt: "asc" }],
        take: 50,
        select: {
          id: true,
          status: true,
          pickupQueuePosition: true,
          holdUntil: true,
          createdAt: true,
        },
      });

      return { queue: rows };
    }
  );

  /** Staff claims next step — moves `held` → `claimed` (POS conflict uses `released` + reason separately). */
  app.post(
    "/api/v1/reservations/:reservationId/claim",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const reservationId = z.object({ reservationId: z.string().uuid() }).parse(req.params)
        .reservationId;

      const resv = await prisma.reservation.findFirst({
        where: { id: reservationId, tenantId },
      });
      if (!resv) return reply.code(404).send({ error: "not_found" });
      if (resv.status !== "held") {
        return reply.code(409).send({ error: "invalid_state", status: resv.status });
      }

      await prisma.reservation.update({
        where: { id: reservationId },
        data: { status: "claimed", conflictReason: null },
      });

      await prisma.auditEvent.create({
        data: {
          tenantId,
          actorUserId: req.user.sub,
          action: "reservation.claim",
          payload: { reservation_id: reservationId },
        },
      });

      return { ok: true, status: "claimed" };
    }
  );

  /** Fulfillment — decrements on-hand and reserved (sale); `claimed` → `completed`. */
  app.post(
    "/api/v1/reservations/:reservationId/complete",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const reservationId = z.object({ reservationId: z.string().uuid() }).parse(req.params)
        .reservationId;

      try {
        await withTenant(tenantId, async (tx) => {
          const resv = await tx.reservation.findFirst({
            where: { id: reservationId, tenantId },
            include: { lines: true },
          });
          if (!resv) throw Object.assign(new Error("not_found"), { code: "NOT_FOUND" });
          if (resv.status !== "claimed") {
            throw Object.assign(new Error("bad_state"), { code: "BAD_STATE" });
          }

          for (const line of resv.lines) {
            const rows = await tx.$queryRaw<{ id: string }[]>`
              UPDATE inventory_positions
              SET quantity_reserved = quantity_reserved - ${line.quantity},
                  quantity_on_hand_pos = quantity_on_hand_pos - ${line.quantity},
                  pos_snapshot_at = now(),
                  row_version = row_version + 1
              WHERE tenant_id = ${tenantId}::uuid
                AND location_id = ${resv.locationId}::uuid
                AND package_id = ${line.packageId}::uuid
                AND quantity_reserved >= ${line.quantity}
                AND quantity_on_hand_pos >= ${line.quantity}
              RETURNING id`;
            if (!rows.length) {
              throw Object.assign(new Error("inventory_conflict"), {
                code: "POS_CONFLICT",
              });
            }
          }

          await tx.reservation.update({
            where: { id: resv.id },
            data: { status: "completed", conflictReason: null },
          });
        });
      } catch (e: unknown) {
        const code =
          typeof e === "object" && e !== null && "code" in e
            ? String((e as { code?: string }).code)
            : "";
        if (code === "NOT_FOUND") return reply.code(404).send({ error: "not_found" });
        if (code === "BAD_STATE") return reply.code(409).send({ error: "invalid_state" });
        if (code === "POS_CONFLICT") {
          await prisma.reservation.updateMany({
            where: { id: reservationId, tenantId },
            data: {
              status: "released",
              conflictReason: "pos_oversell",
            },
          });
          return reply.code(409).send({ code: "POS_CONFLICT", error: "pos_oversell" });
        }
        throw e;
      }

      await prisma.auditEvent.create({
        data: {
          tenantId,
          actorUserId: req.user.sub,
          action: "reservation.complete",
          payload: { reservation_id: reservationId },
        },
      });

      return { ok: true, status: "completed" };
    }
  );

  app.post(
    "/api/v1/reservations/release",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = z.object({ reservationId: z.string().uuid() }).safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      try {
        await withTenant(tenantId, async (tx) => {
          const resv = await tx.reservation.findFirst({
            where: { id: parsed.data.reservationId, tenantId },
            include: { lines: true },
          });
          if (!resv) throw Object.assign(new Error("not_found"), { code: "NOT_FOUND" });
          if (resv.status !== "held" && resv.status !== "claimed") {
            throw Object.assign(new Error("invalid_state"), { code: "INVALID_RELEASE_STATE" });
          }

          for (const line of resv.lines) {
            await tx.$executeRaw`
              UPDATE inventory_positions
              SET quantity_reserved = quantity_reserved - ${line.quantity},
                  pos_snapshot_at = now(),
                  row_version = row_version + 1
              WHERE tenant_id = ${tenantId}::uuid
                AND location_id = ${resv.locationId}::uuid
                AND package_id = ${line.packageId}::uuid`;
          }

          await tx.reservation.update({
            where: { id: resv.id },
            data: { status: "released" },
          });
        });
      } catch (e: unknown) {
        const code =
          typeof e === "object" && e !== null && "code" in e
            ? String((e as { code?: string }).code)
            : "";
        if (code === "NOT_FOUND") return reply.code(404).send({ error: "not_found" });
        if (code === "INVALID_RELEASE_STATE") {
          return reply.code(409).send({ error: "invalid_state" });
        }
        throw e;
      }

      return { ok: true };
    }
  );
};
