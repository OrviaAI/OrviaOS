import type { FastifyReply, FastifyRequest } from "fastify";
import type { TenantRole } from "@prisma/client";

/** Roles allowed to mutate integrations / POS sync */
export const CONNECTOR_ROLES: TenantRole[] = ["owner", "admin"];

/** Roles allowed to adjust inventory / reservations on floor */
export const FLOOR_ROLES: TenantRole[] = [
  "owner",
  "admin",
  "location_manager",
  "budtender",
];

/** Marketing campaigns + SMS */
export const MARKETING_ROLES: TenantRole[] = ["owner", "admin", "marketer"];

/** Billing / checkout sessions */
export const BILLING_ROLES: TenantRole[] = ["owner", "admin"];

/** Tax lines + promo evaluation configuration */
export const TAX_PROMO_ROLES: TenantRole[] = ["owner", "admin", "marketer"];

/** Read-mostly analyst */
export const READ_ALL_ROLES: TenantRole[] = [
  "owner",
  "admin",
  "location_manager",
  "budtender",
  "marketer",
  "auditor_readonly",
];

export function tenantRolesPreHandler(allowed: TenantRole[]) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const role = req.user?.role as TenantRole | undefined;
    if (!role || !allowed.includes(role)) {
      void reply.code(403).send({
        error: "forbidden_role",
        allowed_roles: allowed,
      });
      return;
    }
  };
}
