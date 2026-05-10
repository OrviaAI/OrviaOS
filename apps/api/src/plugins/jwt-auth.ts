import type { FastifyPluginAsync } from "fastify";
import jwt from "@fastify/jwt";
import fp from "fastify-plugin";

/** JWT access tokens carry staff user id (`sub`) and active tenant (`tid`). */
const jwtAuthPluginImpl: FastifyPluginAsync = async (app) => {
  await app.register(jwt, {
    secret: process.env.JWT_SECRET ?? "development-only-change-me",
  });

  app.decorate("authenticate", async (req, reply) => {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: "unauthorized" });
    }
  });
};

/** Break encapsulation so `authenticate` is visible to sibling route plugins (Fastify v5). */
export const jwtAuthPlugin = fp(jwtAuthPluginImpl, { name: "jwt-auth" });
