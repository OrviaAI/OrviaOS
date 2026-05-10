import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { withTenant } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { requireWritableBilling } from "../lib/billing.js";
import { FLOOR_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

const reserveBody = z.object({
  locationId: z.string().uuid(),
  packageId: z.string().uuid(),
  quantity: z.number().int().positive(),
});

/** Implements §C.1 conditional UPDATE for reservation quantity on inventory_position. */
export const inventoryRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/v1/inventory/reserve",
    { preHandler: [app.authenticate, tenantRolesPreHandler(FLOOR_ROLES)] },
    async (req, reply) => {
    const tenantId = authTenantId(req);
    const billing = await requireWritableBilling(reply, tenantId);
    if (!billing) return;

    const parsed = reserveBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

    const { locationId, packageId, quantity } = parsed.data;

    try {
      const rows = await withTenant(tenantId, async (tx) =>
        tx.$queryRaw<{ id: string }[]>`
          UPDATE inventory_positions
          SET quantity_reserved = quantity_reserved + ${quantity},
              pos_snapshot_at = now(),
              row_version = row_version + 1
          WHERE tenant_id = ${tenantId}::uuid
            AND location_id = ${locationId}::uuid
            AND package_id = ${packageId}::uuid
            AND quantity_on_hand_pos - quantity_reserved - quantity_pending_sale >= ${quantity}
          RETURNING id`
      );

      if (!rows.length) {
        return reply.code(409).send({
          code: "INSUFFICIENT_STOCK",
          detail: { package_id: packageId },
        });
      }

      return { ok: true, inventory_position_id: rows[0]!.id };
    } catch (e) {
      app.log.error(e);
      return reply.code(500).send({ error: "reserve_failed" });
    }
  });
};
