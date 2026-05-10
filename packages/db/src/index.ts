import { PrismaClient, type Prisma } from "@prisma/client";
import type { BillingStatus } from "@prisma/client";

export type { BillingStatus };
export type { Prisma };

export const prisma = new PrismaClient({
  log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
});

export type { PrismaClient };

/** Wrap tenant-scoped work with SET LOCAL app.tenant_id (PgBouncer transaction-safe). */
export async function withTenant<T>(
  tenantId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      `SELECT set_config('app.tenant_id', $1, true)`,
      tenantId
    );
    return fn(tx);
  });
}

export async function assertTenantMembership(userId: string, tenantId: string): Promise<void> {
  const m = await prisma.tenantMembership.findFirst({
    where: { userId, tenantId },
  });
  if (!m) {
    const err = new Error("membership_denied");
    (err as Error & { code?: string }).code = "MEMBERSHIP_DENIED";
    throw err;
  }
}

export function assertBillingAllowsWrites(status: BillingStatus): void {
  if (status === "canceled" || status === "past_due") {
    const err = new Error("billing_blocked");
    (err as Error & { code?: string }).code = "BILLING_BLOCKED";
    throw err;
  }
}
