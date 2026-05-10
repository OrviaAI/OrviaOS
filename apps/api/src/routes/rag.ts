import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prisma } from "@orvia/db";
import { authTenantId } from "../lib/request-auth.js";
import { READ_ALL_ROLES, tenantRolesPreHandler } from "../lib/rbac.js";

/** Grounding validator — reply must reference chunk UUIDs from retrieval set. */
function groundingValidator(replyText: string, chunkIds: string[]): boolean {
  const cited = [...replyText.matchAll(/chunk:([0-9a-f-]{36})/gi)].map((m) => m[1]!.toLowerCase());
  if (!cited.length) return false;
  const allowed = new Set(chunkIds.map((id) => id.toLowerCase()));
  return cited.every((id) => allowed.has(id));
}

const phase2RagEnabled = process.env.ORVIA_PHASE2_RAG_ENABLED === "true";

export const ragRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    "/api/v1/rag/query",
    { preHandler: [app.authenticate, tenantRolesPreHandler(READ_ALL_ROLES)] },
    async (req, reply) => {
      if (!phase2RagEnabled) {
        return reply.code(501).send({
          error: "phase2_rag_disabled",
          hint: "RAG/retrieval is Phase 2. Set ORVIA_PHASE2_RAG_ENABLED=true to enable the stub.",
        });
      }
      const tenantId = authTenantId(req);
      const parsed = z.object({ q: z.string().min(1) }).safeParse(req.body);
      if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

      const chunks = await prisma.knowledgeChunk.findMany({
        where: {
          tenantId,
          body: { contains: parsed.data.q, mode: "insensitive" },
        },
        take: 8,
        select: { id: true, title: true, body: true, source: true },
      });

      const chunkIds = chunks.map((c) => c.id);
      const context = chunks
        .map((c) => `chunk:${c.id} ${c.title ?? ""}\n${c.body}`)
        .join("\n---\n");

      const firstId = chunkIds[0];
      const stubReply = firstId
        ? `chunk:${firstId} Summary: ${context.slice(0, 600)}`
        : "No grounded chunks matched; ingest tenant knowledge or broaden the query.";

      const groundingOk =
        chunkIds.length === 0 ? true : groundingValidator(stubReply, chunkIds);

      return {
        chunks,
        reply: stubReply,
        grounding_ok: groundingOk,
      };
    }
  );
};
