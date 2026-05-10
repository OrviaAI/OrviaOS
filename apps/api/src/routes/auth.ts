import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  assertTenantMembership,
  prisma,
} from "@orvia/db";
import { hashPassword, verifyPassword } from "@orvia/shared";

const loginBody = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const bootstrapBody = z.object({
  userId: z.string().uuid(),
  tenantId: z.string().uuid(),
});

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/v1/auth/login", async (req, reply) => {
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email },
    });
    if (!user?.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return reply.code(401).send({ error: "invalid_credentials" });
    }

    const session = await prisma.tenantSession.findUnique({
      where: { userId: user.id },
    });
    const tenantId = session?.activeTenantId;
    if (!tenantId) {
      return reply.code(400).send({ error: "no_active_tenant_set_call_session_api" });
    }

    await assertTenantMembership(user.id, tenantId);
    const membership = await prisma.tenantMembership.findFirst({
      where: { userId: user.id, tenantId },
    });

    const token = await reply.jwtSign(
      {
        sub: user.id,
        tid: tenantId,
        role: membership?.role,
      },
      { expiresIn: process.env.JWT_EXPIRES_IN ?? "12h" }
    );

    return {
      access_token: token,
      token_type: "Bearer" as const,
      expires_in: process.env.JWT_EXPIRES_IN ?? "12h",
    };
  });

  /** Machine/bootstrap token when ORVIA_BOOTSTRAP_SECRET is configured (tests + provisioning only). */
  app.post("/api/v1/auth/bootstrap", async (req, reply) => {
    const hdr = req.headers["x-bootstrap-secret"];
    const secret =
      typeof hdr === "string" ? hdr : Array.isArray(hdr) ? hdr[0] : "";
    if (!process.env.ORVIA_BOOTSTRAP_SECRET || secret !== process.env.ORVIA_BOOTSTRAP_SECRET) {
      return reply.code(403).send({ error: "bootstrap_disabled" });
    }

    const parsed = bootstrapBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send(parsed.error.flatten());

    await assertTenantMembership(parsed.data.userId, parsed.data.tenantId);
    const membership = await prisma.tenantMembership.findFirst({
      where: {
        userId: parsed.data.userId,
        tenantId: parsed.data.tenantId,
      },
    });

    const token = await reply.jwtSign(
      {
        sub: parsed.data.userId,
        tid: parsed.data.tenantId,
        role: membership?.role,
      },
      { expiresIn: process.env.JWT_EXPIRES_IN ?? "12h" }
    );

    return { access_token: token, token_type: "Bearer" as const };
  });

  app.post("/api/v1/auth/register-password", async (req, reply) => {
    const body = z
      .object({
        email: z.string().email(),
        password: z.string().min(8),
      })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send(body.error.flatten());

    const setupSecret = req.headers["x-setup-secret"];
    const s =
      typeof setupSecret === "string" ? setupSecret : Array.isArray(setupSecret) ? setupSecret[0] : "";
    if (!process.env.ORVIA_SETUP_SECRET || s !== process.env.ORVIA_SETUP_SECRET) {
      return reply.code(403).send({ error: "setup_disabled" });
    }

    const hash = hashPassword(body.data.password);
    await prisma.user.update({
      where: { email: body.data.email },
      data: { passwordHash: hash },
    });

    return { ok: true };
  });
};
