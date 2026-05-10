import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  computeNjRetailTaxLine,
  municipalRetailBasisPoints,
  njMedicalRetailOverlay,
} from "@orvia/compliance-nj";
import { evaluatePromoUnified } from "@orvia/promotions";
import { prisma } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { TAX_PROMO_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

export const taxPromoRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/v1/tax/nj/retail-line",
    { preHandler: [app.authenticate, tenantRolesPreHandler(TAX_PROMO_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const parsed = z
        .object({
          taxableAmountCents: z.coerce.bigint(),
          municipalBasisPoints: z.number().int().nonnegative().optional(),
          medicalPatientVerified: z.boolean().optional(),
          locationId: z.string().uuid().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      let municipalBp = parsed.data.municipalBasisPoints ?? 0;
      if (parsed.data.locationId) {
        const loc = await prisma.location.findFirst({
          where: { id: parsed.data.locationId, tenantId },
          select: { municipalityCode: true },
        });
        if (loc?.municipalityCode) {
          municipalBp = municipalRetailBasisPoints(loc.municipalityCode);
        }
      }

      const overlay = njMedicalRetailOverlay({
        medicalPatientVerified: parsed.data.medicalPatientVerified ?? false,
        municipalBasisPoints: municipalBp,
      });

      const line = computeNjRetailTaxLine({
        taxableAmountCents: parsed.data.taxableAmountCents,
        municipalBasisPoints: overlay.municipalBasisPoints,
      });

      return {
        ...line,
        medical_overlay: overlay,
      };
    }
  );

  app.post(
    "/api/v1/promotions/evaluate",
    { preHandler: [app.authenticate, tenantRolesPreHandler(TAX_PROMO_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const parsed = z
        .object({
          cartKey: z.string().min(4),
          celAstJson: z.unknown(),
          contextJson: z.record(z.unknown()),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const result = evaluatePromoUnified({
        celAstJson: parsed.data.celAstJson,
        contextJson: parsed.data.contextJson,
      });

      await prisma.promoEvaluationSnapshot.upsert({
        where: {
          tenantId_cartKey: {
            tenantId,
            cartKey: parsed.data.cartKey,
          },
        },
        create: {
          tenantId,
          cartKey: parsed.data.cartKey,
          celAstJson: parsed.data.celAstJson as object,
          resultJson: result as object,
        },
        update: {
          celAstJson: parsed.data.celAstJson as object,
          resultJson: result as object,
        },
      });

      return result;
    }
  );
};
