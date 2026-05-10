import type { FastifyPluginAsync } from "fastify";
import { prisma } from "@orvia/db";

/** Synthetic checks for Better Stack / status page ingestion. */
export const statusRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/v1/status/summary", async (_req, reply) => {
    const started = Date.now();
    try {
      await prisma.$queryRaw`SELECT 1`;
      return {
        ok: true,
        db_latency_ms: Date.now() - started,
        revision: process.env.GIT_REVISION ?? "unknown",
      };
    } catch (e) {
      app.log.error(e);
      return reply.code(503).send({ ok: false, db_latency_ms: null });
    }
  });
};
