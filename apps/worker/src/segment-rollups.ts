import { prisma } from "@orvia/db";

/** Rule-based segment DSL executor (scheduled materialization / counts). */
export async function runSegmentRollups(): Promise<void> {
  const segments = await prisma.segmentDefinition.findMany({ take: 50 });
  for (const seg of segments) {
    const dsl = seg.dslJson as Record<string, unknown>;
    if (dsl.all === true) {
      const n = await prisma.customer.count({
        where: { tenantId: seg.tenantId, deletedAt: null },
      });
      console.log(`[segments] ${seg.name} tenant=${seg.tenantId} matched=${n} (all)`);
      continue;
    }
    if (typeof dsl.tag === "string") {
      const customers = await prisma.customer.findMany({
        where: { tenantId: seg.tenantId, deletedAt: null },
        take: 1000,
        select: { id: true, preferencesJson: true },
      });
      const matched = customers.filter(
        (c) =>
          c.preferencesJson &&
          typeof c.preferencesJson === "object" &&
          (c.preferencesJson as { tag?: string }).tag === dsl.tag
      );
      console.log(
        `[segments] ${seg.name} tenant=${seg.tenantId} tag=${dsl.tag} matched=${matched.length}`
      );
    }
  }
}
