/**
 * Dev / local test seed — idempotent upserts for one tenant + staff user.
 * Run: `DATABASE_URL=... pnpm exec prisma db seed` from `packages/db`.
 */
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "@orvia/shared";

const prisma = new PrismaClient();

const TENANT_SLUG = "orvia-dev";

const USER_EMAIL = process.env.ORVIA_SEED_USER_EMAIL ?? "dev@orvia.test";
/** Local-only default; override with ORVIA_SEED_USER_PASSWORD */
const USER_PASSWORD = process.env.ORVIA_SEED_USER_PASSWORD ?? "OrviaDev123!";

async function main() {
  const passwordHash = hashPassword(USER_PASSWORD);

  const tenant = await prisma.tenant.upsert({
    where: { slug: TENANT_SLUG },
    create: {
      slug: TENANT_SLUG,
      name: "Orvia Dev Tenant",
      billingStatus: "active",
      billingPlanKey: "platform",
    },
    update: {
      billingStatus: "active",
      billingPlanKey: "platform",
    },
  });

  const user = await prisma.user.upsert({
    where: { email: USER_EMAIL },
    create: {
      email: USER_EMAIL,
      passwordHash,
    },
    update: {
      passwordHash,
    },
  });

  await prisma.tenantMembership.upsert({
    where: {
      tenantId_userId: { tenantId: tenant.id, userId: user.id },
    },
    create: {
      tenantId: tenant.id,
      userId: user.id,
      role: "owner",
    },
    update: {
      role: "owner",
    },
  });

  await prisma.tenantSession.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      activeTenantId: tenant.id,
    },
    update: {
      activeTenantId: tenant.id,
    },
  });

  let location = await prisma.location.findFirst({
    where: { tenantId: tenant.id, name: "Dev Storefront" },
  });
  if (!location) {
    location = await prisma.location.create({
      data: {
        tenantId: tenant.id,
        name: "Dev Storefront",
        timezone: "America/New_York",
      },
    });
  }

  const ping = await prisma.$queryRaw<{ one: number }[]>`
    SELECT 1 AS one
  `;

  console.log(
    JSON.stringify(
      {
        ok: true,
        db_connectivity: ping[0]?.one === 1,
        tenant_id: tenant.id,
        tenant_slug: tenant.slug,
        user_id: user.id,
        email: USER_EMAIL,
        location_id: location.id,
        login: {
          path: "POST /api/v1/auth/login",
          body: { email: USER_EMAIL, password: "<<ORVIA_SEED_USER_PASSWORD or default>>" },
        },
      },
      null,
      2
    )
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
