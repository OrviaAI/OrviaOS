import { MeiliSearch } from "meilisearch";

export interface ProductIndexDoc {
  id: string;
  tenant_id: string;
  title: string;
  category?: string | null;
}

/** Maps a DB SKU row to the Meilisearch document shape (parity tests vs DB). */
export function skuRowToProductDoc(sku: {
  id: string;
  tenantId: string;
  title: string;
  category?: string | null;
}): ProductIndexDoc {
  return {
    id: sku.id,
    tenant_id: sku.tenantId,
    title: sku.title,
    category: sku.category ?? null,
  };
}

/** Upsert SKU documents into tenant-scoped Meilisearch index (`products_{tenantId}`). */
export async function upsertProductDocuments(
  client: MeiliSearch,
  tenantId: string,
  docs: ProductIndexDoc[]
): Promise<void> {
  if (!docs.length) return;
  const indexUid = `products_${tenantId.replace(/-/g, "")}`;
  const idx = client.index(indexUid);
  try {
    await idx.updateDocuments(docs, { primaryKey: "id" });
  } catch {
    await client.createIndex(indexUid, { primaryKey: "id" });
    await idx.updateDocuments(docs, { primaryKey: "id" });
  }
}
