import type { Prisma } from "@orvia/db";
import { prisma } from "@orvia/db";

export interface CatalogLineItem {
  externalId: string;
  name: string;
  sku?: string;
  quantity?: number;
}

export function normalizeExternalItemKey(raw: string): string {
  return raw.trim().toUpperCase();
}

function dedupeItems(items: CatalogLineItem[]): { items: CatalogLineItem[]; conflicts: string[] } {
  const conflicts: string[] = [];
  const byKey = new Map<string, CatalogLineItem>();
  for (const it of items) {
    const k = normalizeExternalItemKey(it.externalId);
    const prev = byKey.get(k);
    if (prev && prev.name !== it.name) {
      conflicts.push(`duplicate_external_key_divergent_title:${k}`);
    }
    byKey.set(k, it);
  }
  return { items: [...byKey.values()], conflicts };
}

async function ensureHierarchy(tx: Prisma.TransactionClient, tenantId: string) {
  let brand = await tx.brand.findFirst({ where: { tenantId, name: "POS Catalog" } });
  if (!brand) {
    brand = await tx.brand.create({ data: { tenantId, name: "POS Catalog" } });
  }
  let pf = await tx.productFamily.findFirst({
    where: { tenantId, brandId: brand.id, name: "Imported" },
  });
  if (!pf) {
    pf = await tx.productFamily.create({
      data: { tenantId, brandId: brand.id, name: "Imported" },
    });
  }
  return { brand, productFamily: pf };
}

/**
 * Upsert external maps, SKUs, packages, and inventory positions from a Dutchie catalog snapshot or webhook.
 */
export async function ingestCatalogLines(params: {
  tenantId: string;
  posConnectionId: string;
  items: CatalogLineItem[];
  defaultLocationId?: string | null;
}): Promise<{ mapped: number; conflicts: string[] }> {
  const { items: deduped, conflicts: dedupeConflicts } = dedupeItems(params.items);
  const conflicts = [...dedupeConflicts];

  const locationId =
    params.defaultLocationId ??
    (
      await prisma.location.findFirst({
        where: { tenantId: params.tenantId },
        select: { id: true },
      })
    )?.id;

  if (!locationId) {
    throw new Error("no_location_for_tenant");
  }

  await prisma.$transaction(async (tx) => {
    const { productFamily } = await ensureHierarchy(tx, params.tenantId);

    for (const item of deduped) {
      const extKey = normalizeExternalItemKey(item.externalId);
      const existingMap = await tx.externalProductMap.findFirst({
        where: {
          tenantId: params.tenantId,
          posConnectionId: params.posConnectionId,
          externalItemKey: extKey,
        },
      });

      const qty = Math.max(0, Math.floor(item.quantity ?? 0));

      if (!existingMap) {
        const sku = await tx.sku.create({
          data: {
            tenantId: params.tenantId,
            productFamilyId: productFamily.id,
            title: item.name.slice(0, 500),
            pricingDefaultCents: 0n,
            embeddingDirty: true,
          },
        });

        const batch = await tx.batch.create({
          data: { tenantId: params.tenantId, skuId: sku.id },
        });
        const pkg = await tx.package.create({
          data: {
            tenantId: params.tenantId,
            batchId: batch.id,
            externalIds: {
              dutchie: item.externalId,
              sku: item.sku ?? null,
            } as Prisma.InputJsonValue,
          },
        });

        await tx.externalProductMap.create({
          data: {
            tenantId: params.tenantId,
            posConnectionId: params.posConnectionId,
            externalItemKey: extKey,
            skuId: sku.id,
          },
        });

        if (qty > 0) {
          await tx.inventoryPosition.upsert({
            where: {
              tenantId_locationId_packageId: {
                tenantId: params.tenantId,
                locationId,
                packageId: pkg.id,
              },
            },
            create: {
              tenantId: params.tenantId,
              locationId,
              packageId: pkg.id,
              quantityOnHandPos: qty,
            },
            update: {
              quantityOnHandPos: qty,
              posSnapshotAt: new Date(),
              rowVersion: { increment: 1 },
            },
          });
        }
      } else {
        const pkg = await tx.package.findFirst({
          where: {
            tenantId: params.tenantId,
            batch: { skuId: existingMap.skuId },
          },
          orderBy: { createdAt: "desc" },
        });
        if (pkg && qty >= 0) {
          await tx.inventoryPosition.upsert({
            where: {
              tenantId_locationId_packageId: {
                tenantId: params.tenantId,
                locationId,
                packageId: pkg.id,
              },
            },
            create: {
              tenantId: params.tenantId,
              locationId,
              packageId: pkg.id,
              quantityOnHandPos: qty,
            },
            update: {
              quantityOnHandPos: qty,
              posSnapshotAt: new Date(),
              rowVersion: { increment: 1 },
            },
          });
        }
      }
    }

    await tx.posConnection.update({
      where: { id: params.posConnectionId },
      data: {
        lastSyncAt: new Date(),
        lastErrorAt: null,
        consecutiveFailures: 0,
        healthJson: {
          last_ingest_at: new Date().toISOString(),
          ingest_conflicts: conflicts,
        } as Prisma.InputJsonValue,
      },
    });
  });

  return { mapped: deduped.length, conflicts };
}
