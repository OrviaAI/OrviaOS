import { prisma } from "@orvia/db";
import { createSearchDepsFromEnv, skuRowToProductDoc, upsertProductDocuments } from "@orvia/search";

export async function incrementalMeilisearchIndex(): Promise<{ batches: number }> {
  let batches = 0;
  const deps = createSearchDepsFromEnv();
  const tenants = await prisma.tenant.findMany({ select: { id: true }, take: 40 });

  for (const t of tenants) {
    const dirty = await prisma.sku.findMany({
      where: { tenantId: t.id, searchIndexDirty: true },
      take: 300,
      select: { id: true, tenantId: true, title: true, category: true },
    });
    if (!dirty.length) continue;

    await upsertProductDocuments(
      deps.client,
      t.id,
      dirty.map((s) => skuRowToProductDoc(s))
    );

    await prisma.sku.updateMany({
      where: { id: { in: dirty.map((d) => d.id) } },
      data: { searchIndexDirty: false },
    });
    batches++;
  }

  return { batches };
}
