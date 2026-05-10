import type { FastifyPluginAsync } from "fastify";
import type { Prisma } from "@orvia/db";
import { z } from "zod";
import { prisma, withTenant } from "@orvia/db";
import { encryptEnvelopeUtf8, loadDataDekFromEnv, phoneLookupHmac } from "@orvia/shared";
import { authTenantId } from "../lib/request-auth.js";
import {
  requireEntitledFeature,
  requireWritableBilling,
} from "../lib/billing.js";
import { READ_ALL_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

function hmacKey(): Buffer {
  const hex = process.env.ORVIA_PII_HMAC_KEY;
  if (hex) {
    const buf = Buffer.from(hex, "hex");
    if (buf.length === 32) return buf;
  }
  return Buffer.alloc(32, 1);
}

const createBody = z.object({
  phoneE164: z.string().optional(),
  email: z.string().email().optional(),
});

function parseCsvRows(csvText: string): string[][] {
  return csvText
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.split(",").map((c) => c.trim()));
}

export type CsvColumnMapping = { phone?: string; email?: string };

function csvMappingFromSettings(settingsJson: unknown): CsvColumnMapping {
  if (!settingsJson || typeof settingsJson !== "object") return {};
  const raw = (settingsJson as Record<string, unknown>).customerCsvColumnMapping;
  if (!raw || typeof raw !== "object") return {};
  const o = raw as Record<string, unknown>;
  return {
    phone: typeof o.phone === "string" ? o.phone : undefined,
    email: typeof o.email === "string" ? o.email : undefined,
  };
}

function resolveCsvColumnIndices(
  headerCells: string[],
  mapping: CsvColumnMapping
): { phoneIdx: number; emailIdx: number } {
  const lowered = headerCells.map((h) => h.trim().toLowerCase());
  let phoneIdx = -1;
  let emailIdx = -1;
  if (mapping.phone?.trim()) {
    const t = mapping.phone.trim().toLowerCase();
    phoneIdx = lowered.findIndex((h) => h === t);
  }
  if (phoneIdx < 0) phoneIdx = lowered.findIndex((h) => h.includes("phone"));
  if (mapping.email?.trim()) {
    const t = mapping.email.trim().toLowerCase();
    emailIdx = lowered.findIndex((h) => h === t);
  }
  if (emailIdx < 0) emailIdx = lowered.findIndex((h) => h.includes("email"));
  return { phoneIdx, emailIdx };
}

export const customerRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/v1/customers",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = createBody.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const dek = loadDataDekFromEnv();
      let phoneCiphertext: Buffer | undefined;
      let phoneLookup: Buffer | undefined;
      let emailCiphertext: Buffer | undefined;
      let emailLookup: Buffer | undefined;

      if (parsed.data.phoneE164) {
        phoneLookup = phoneLookupHmac(hmacKey(), parsed.data.phoneE164);
        if (dek) {
          const enc = encryptEnvelopeUtf8(parsed.data.phoneE164, dek);
          phoneCiphertext = Buffer.from(enc, "utf8");
        }
      }
      if (parsed.data.email) {
        const em = parsed.data.email.toLowerCase();
        emailLookup = phoneLookupHmac(hmacKey(), `email:${em}`);
        if (dek) {
          const enc = encryptEnvelopeUtf8(em, dek);
          emailCiphertext = Buffer.from(enc, "utf8");
        }
      }

      const row = await withTenant(tenantId, async (tx) =>
        tx.customer.create({
          data: {
            tenantId,
            phoneCiphertext: phoneCiphertext
              ? new Uint8Array(phoneCiphertext)
              : null,
            phoneLookupHmac: phoneLookup ? new Uint8Array(phoneLookup) : null,
            emailCiphertext: emailCiphertext
              ? new Uint8Array(emailCiphertext)
              : null,
            emailLookupHmac: emailLookup ? new Uint8Array(emailLookup) : null,
          },
        })
      );

      return { id: row.id };
    }
  );

  app.get(
    "/api/v1/customers/lookup",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const parsed = z.object({ phoneE164: z.string().min(8) }).safeParse(req.query);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const h = phoneLookupHmac(hmacKey(), parsed.data.phoneE164);
      const row = await prisma.customer.findFirst({
        where: { tenantId, phoneLookupHmac: new Uint8Array(h) },
        select: { id: true, createdAt: true },
      });
      if (!row) return reply.code(404).send({ error: "not_found" });
      return { id: row.id, created_at: row.createdAt };
    }
  );

  app.get(
    "/api/v1/customers/import-profile",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req) => {
      const tenantId = authTenantId(req);
      const t = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { settingsJson: true },
      });
      return { column_mapping: csvMappingFromSettings(t?.settingsJson) };
    }
  );

  app.put(
    "/api/v1/customers/import-profile",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = z
        .object({
          columnMapping: z.object({
            phone: z.string().optional(),
            email: z.string().optional(),
          }),
        })
        .safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const existing = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { settingsJson: true },
      });
      const base =
        existing?.settingsJson && typeof existing.settingsJson === "object"
          ? (existing.settingsJson as Record<string, unknown>)
          : {};
      const next = {
        ...base,
        customerCsvColumnMapping: parsed.data.columnMapping,
      } satisfies Record<string, unknown>;

      await prisma.tenant.update({
        where: { id: tenantId },
        data: { settingsJson: next as Prisma.InputJsonValue },
      });

      await prisma.auditEvent.create({
        data: {
          tenantId,
          actorUserId: req.user.sub,
          action: "customer.import_profile_updated",
          payload: { column_mapping: parsed.data.columnMapping },
        },
      });

      return { ok: true, column_mapping: parsed.data.columnMapping };
    }
  );

  /** CSV import stub — validates rows and returns a dry-run report. */
  app.post(
    "/api/v1/customers/import-csv",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const parsed = z.object({ csvText: z.string().min(1) }).safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const t = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { settingsJson: true },
      });
      const mapping = csvMappingFromSettings(t?.settingsJson);

      const rows = parseCsvRows(parsed.data.csvText);
      const headerCells = rows[0] ?? [];
      const { phoneIdx, emailIdx } = resolveCsvColumnIndices(headerCells, mapping);
      return {
        dry_run: true,
        rows_seen: Math.max(0, rows.length - 1),
        column_mapping: mapping,
        columns_detected: {
          phone_column: phoneIdx >= 0 ? phoneIdx : null,
          email_column: emailIdx >= 0 ? emailIdx : null,
        },
      };
    }
  );

  app.post(
    "/api/v1/customers/import-csv/commit",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;
      if (!(await requireEntitledFeature(reply, tenantId, "api_bulk_import"))) return;

      const parsed = z.object({ csvText: z.string().min(1) }).safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const tset = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { settingsJson: true },
      });
      const mapping = csvMappingFromSettings(tset?.settingsJson);

      const rows = parseCsvRows(parsed.data.csvText);
      const headerCells = rows[0] ?? [];
      const { phoneIdx, emailIdx } = resolveCsvColumnIndices(headerCells, mapping);

      const dek = loadDataDekFromEnv();
      let processed = 0;

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r?.length) continue;
        const rawPhone = phoneIdx >= 0 ? r[phoneIdx] : undefined;
        const rawEmail = emailIdx >= 0 ? r[emailIdx] : undefined;

        let phoneE164: string | undefined;
        if (rawPhone && /^\+[1-9]\d{6,14}$/.test(rawPhone)) {
          phoneE164 = rawPhone;
        }

        let email: string | undefined;
        if (rawEmail?.includes("@")) {
          const em = z.string().email().safeParse(rawEmail);
          if (em.success) email = em.data;
        }

        if (!phoneE164 && !email) continue;

        let phoneCiphertext: Buffer | undefined;
        let phoneLookup: Buffer | undefined;
        let emailCiphertext: Buffer | undefined;
        let emailLookup: Buffer | undefined;

        if (phoneE164) {
          phoneLookup = phoneLookupHmac(hmacKey(), phoneE164);
          if (dek) {
            const enc = encryptEnvelopeUtf8(phoneE164, dek);
            phoneCiphertext = Buffer.from(enc, "utf8");
          }
        }
        if (email) {
          const em = email.toLowerCase();
          emailLookup = phoneLookupHmac(hmacKey(), `email:${em}`);
          if (dek) {
            const enc = encryptEnvelopeUtf8(em, dek);
            emailCiphertext = Buffer.from(enc, "utf8");
          }
        }

        await withTenant(tenantId, async (tx) =>
          tx.customer.create({
            data: {
              tenantId,
              phoneCiphertext: phoneCiphertext
                ? new Uint8Array(phoneCiphertext)
                : null,
              phoneLookupHmac: phoneLookup ? new Uint8Array(phoneLookup) : null,
              emailCiphertext: emailCiphertext
                ? new Uint8Array(emailCiphertext)
                : null,
              emailLookupHmac: emailLookup ? new Uint8Array(emailLookup) : null,
            },
          })
        );
        processed++;
      }

      await prisma.auditEvent.create({
        data: {
          tenantId,
          actorUserId: req.user.sub,
          action: "customer.csv_import",
          payload: { rows_processed: processed },
        },
      });

      return {
        committed: true,
        rows_processed: processed,
      };
    }
  );

  app.get(
    "/api/v1/customers",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req) => {
      const tenantId = authTenantId(req);
      const rows = await prisma.customer.findMany({
        where: { tenantId, deletedAt: null },
        take: 100,
        orderBy: { createdAt: "desc" },
        select: { id: true, createdAt: true },
      });
      return { customers: rows };
    }
  );

  app.patch(
    "/api/v1/customers/:customerId",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      const tenantId = authTenantId(req);
      const billing = await requireWritableBilling(reply, tenantId);
      if (!billing) return;

      const customerId = z.object({ customerId: z.string().uuid() }).parse(req.params).customerId;
      const parsed = z.object({ deleted: z.boolean().optional() }).safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      if (parsed.data.deleted) {
        await prisma.customer.updateMany({
          where: { id: customerId, tenantId },
          data: { deletedAt: new Date() },
        });
        await prisma.auditEvent.create({
          data: {
            tenantId,
            actorUserId: req.user.sub,
            action: "customer.soft_delete",
            payload: { customer_id: customerId },
          },
        });
      }
      return { ok: true };
    }
  );
};
