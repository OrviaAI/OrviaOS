import { MeiliSearch, type SearchParams } from "meilisearch";
import { type TenantId } from "./branded.js";

export interface SearchProductsDeps {
  client: InstanceType<typeof MeiliSearch>;
}

/** Default Meilisearch client from env (`MEILISEARCH_HOST`, `MEILISEARCH_MASTER_KEY`). */
export function createSearchDepsFromEnv(): SearchProductsDeps {
  const host = process.env.MEILISEARCH_HOST ?? "http://127.0.0.1:7700";
  const apiKey = process.env.MEILISEARCH_MASTER_KEY ?? "";
  const client = new MeiliSearch({ host, apiKey });
  return { client };
}

/** Centralized query layer — never call Meilisearch index API elsewhere (§H.1). */
export async function searchProducts(
  tenantId: TenantId,
  query: string,
  deps: SearchProductsDeps,
  opts?: { filterExtra?: string }
): Promise<unknown> {
  const indexUid = `products_${tenantId.replace(/-/g, "")}`;
  const filter = opts?.filterExtra
    ? `tenant_id = "${tenantId}" AND (${opts.filterExtra})`
    : `tenant_id = "${tenantId}"`;
  const params: SearchParams = {
    filter,
    limit: 20,
  };
  return deps.client.index(indexUid).search(query, params);
}
