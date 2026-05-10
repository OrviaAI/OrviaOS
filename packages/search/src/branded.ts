declare const TenantIdBrand: unique symbol;
export type TenantId = string & { readonly [TenantIdBrand]: typeof TenantIdBrand };

export function asTenantId(id: string): TenantId {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error("Invalid tenant UUID");
  }
  return id as TenantId;
}
