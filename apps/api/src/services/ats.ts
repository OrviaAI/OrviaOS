import type { PrismaClient } from "@prisma/client";

/**
 * ATS sellable units — sum over inventory_positions for packages tied to SKU:
 * quantity_on_hand_pos − quantity_reserved − quantity_pending_sale (floored at 0 per row, then summed).
 */
export async function computeSkuSellableUnits(
  prisma: PrismaClient,
  tenantId: string,
  skuId: string
): Promise<number> {
  const rows = await prisma.inventoryPosition.findMany({
    where: {
      tenantId,
      package: {
        batch: { skuId },
      },
    },
    select: {
      quantityOnHandPos: true,
      quantityReserved: true,
      quantityPendingSale: true,
    },
  });

  let sum = 0;
  for (const r of rows) {
    const avail =
      r.quantityOnHandPos - r.quantityReserved - r.quantityPendingSale;
    sum += Math.max(0, avail);
  }
  return sum;
}
