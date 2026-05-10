import { prisma } from "@orvia/db";
import { buildApp } from "./app.js";

const app = await buildApp();

const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? "0.0.0.0";

try {
  await app.listen({ port, host });
} catch (err) {
  app.log.error(err);
  await prisma.$disconnect();
  process.exit(1);
}
