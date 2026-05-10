import type { FastifyRequest } from "fastify";

export function authTenantId(req: FastifyRequest): string {
  return req.user.tid;
}

export function authUserId(req: FastifyRequest): string {
  return req.user.sub;
}
