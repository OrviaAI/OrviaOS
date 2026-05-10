import { randomUUID } from "node:crypto";
import { execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { PrismaClient } from "@prisma/client";

const dir = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(dir, "..");

const run = process.env.CI === "true" || process.env.RUN_RLS_TEST === "1";

describe.skipIf(!run)("RLS isolation (restricted DB role)", () => {
  let container: Awaited<ReturnType<PostgreSqlContainer["start"]>>;
  let prismaAdmin: PrismaClient;
  let prismaApp: PrismaClient;
  let tenantA: string;
  let tenantB: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine")
      .withDatabase("orvia")
      .withUsername("postgres")
      .withPassword("postgres")
      .start();

    const adminUrl = container.getConnectionUri();
    process.env.DATABASE_URL = adminUrl;

    execSync("pnpm exec prisma generate", {
      cwd: pkgRoot,
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: adminUrl },
    });
    execSync("pnpm exec prisma migrate deploy", {
      cwd: pkgRoot,
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: adminUrl },
    });

    prismaAdmin = new PrismaClient({ datasourceUrl: adminUrl });

    await prismaAdmin.$executeRawUnsafe(`CREATE ROLE orvia_app LOGIN PASSWORD 'orvia_app_test' NOSUPERUSER`);
    await prismaAdmin.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO orvia_app`);
    await prismaAdmin.$executeRawUnsafe(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO orvia_app`
    );
    await prismaAdmin.$executeRawUnsafe(
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO orvia_app`
    );

    const u = new URL(adminUrl);
    u.username = "orvia_app";
    u.password = "orvia_app_test";
    const appUrl = u.toString();
    prismaApp = new PrismaClient({ datasourceUrl: appUrl });

    tenantA = randomUUID();
    tenantB = randomUUID();

    await prismaAdmin.tenant.createMany({
      data: [
        { id: tenantA, slug: `a-${tenantA.slice(0, 8)}`, name: "Tenant A" },
        { id: tenantB, slug: `b-${tenantB.slice(0, 8)}`, name: "Tenant B" },
      ],
    });

    await prismaAdmin.customer.createMany({
      data: [
        { tenantId: tenantA },
        { tenantId: tenantB },
      ],
    });
  }, 180_000);

  afterAll(async () => {
    await prismaApp?.$disconnect();
    await prismaAdmin?.$disconnect();
    await container?.stop();
  });

  it("tenant A cannot see tenant B customers under RLS", async () => {
    await prismaApp.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT set_config('app.tenant_id', $1, true)`, tenantA);
      const rows = await tx.customer.findMany();
      expect(rows.length).toBe(1);
      expect(rows[0]?.tenantId).toBe(tenantA);
    });
  });

  it("tenant B scope returns only B rows", async () => {
    await prismaApp.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT set_config('app.tenant_id', $1, true)`, tenantB);
      const n = await tx.customer.count();
      expect(n).toBe(1);
    });
  });
});
