import type { FastifyPluginAsync } from "fastify";
import type { Prisma } from "@orvia/db";
import { createHash } from "node:crypto";
import { prisma } from "@orvia/db";
import {
  extractCatalogLinesFromDutchiePayload,
  normalizeDutchieWebhookPayload,
} from "../../connectors/dutchie.js";
import { ingestCatalogLines } from "../../services/dutchie-ingest.js";

/** POS / connector inbound events — composite dedupe key §B.3. Verify optional connector webhook secret. */
export const webhookIntegrationRoutes: FastifyPluginAsync = async (app) => {
  app.post("/webhooks/integration/:connector", async (req, reply) => {
    const connector = (req.params as { connector: string }).connector;
    const body = req.body as Record<string, unknown>;
    const tenantHeader = req.headers["x-tenant-id"];
    if (typeof tenantHeader !== "string") return reply.code(400).send({ error: "missing_x_tenant_id" });

    const conn = await prisma.posConnection.findFirst({
      where: { tenantId: tenantHeader, connector },
    });
    const auth = conn?.authJson as { webhookSecret?: string } | undefined;
    const presented = req.headers["x-webhook-signature"];
    const sig = typeof presented === "string" ? presented : Array.isArray(presented) ? presented[0] : "";
    if (auth?.webhookSecret && sig !== auth.webhookSecret) {
      return reply.code(401).send({ error: "bad_webhook_secret" });
    }

    const normalized =
      connector === "dutchie_plus" ? normalizeDutchieWebhookPayload(body) : null;
    const externalEventId = normalized?.externalEventId ?? String(body.event_id ?? body.id ?? "");
    if (!externalEventId) return reply.code(400).send({ error: "missing_event_id" });

    const payloadHash = createHash("sha256").update(JSON.stringify(body)).digest("hex");

    try {
      await prisma.integrationInboundEvent.create({
        data: {
          tenantId: tenantHeader,
          connector,
          externalEventId,
          payloadHash,
          outcome: "accepted",
          processedAt: new Date(),
        },
      });

      if (connector === "dutchie_plus" && conn) {
        const lines = extractCatalogLinesFromDutchiePayload(body);
        if (lines.length) {
          try {
            await ingestCatalogLines({
              tenantId: tenantHeader,
              posConnectionId: conn.id,
              items: lines,
            });
          } catch (ingestErr) {
            await prisma.integrationDlq.create({
              data: {
                tenantId: tenantHeader,
                connector,
                payloadJson: body as Prisma.InputJsonValue,
                errorDetail:
                  ingestErr instanceof Error ? ingestErr.message : "ingest_failed",
              },
            });
          }
        }
      }

      return { status: "processed" };
    } catch (e: unknown) {
      const code =
        typeof e === "object" && e !== null && "code" in e ? String((e as { code?: string }).code) : "";
      if (code === "P2002") {
        const existing = await prisma.integrationInboundEvent.findFirst({
          where: {
            tenantId: tenantHeader,
            connector,
            externalEventId,
          },
        });
        return reply.send({
          status: "duplicate",
          original_processed_at: existing?.processedAt?.toISOString(),
        });
      }
      try {
        await prisma.integrationDlq.create({
          data: {
            tenantId: tenantHeader,
            connector,
            payloadJson: body as Prisma.InputJsonValue,
            errorDetail: e instanceof Error ? e.message : "ingest_failed",
          },
        });
      } catch {
        app.log.error(e);
      }
      return reply.code(500).send({ error: "ingest_failed" });
    }
  });
};
