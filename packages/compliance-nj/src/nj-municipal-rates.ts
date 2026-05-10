/**
 * Municipal cannabis retail add-on basis points (§K.x) — pilot placeholders.
 * Replace with counsel-reviewed schedule before production beyond defaults.
 */
export const NJ_MUNICIPAL_RETAIL_BPS_BY_CODE: Record<string, number> = {
  NEWARK: 100,
  JERSEY_CITY: 100,
  CAMDEN: 50,
};

/** Resolve municipal basis points (hundredths of a percent) from jurisdiction code. */
export function municipalRetailBasisPoints(municipalityCode: string | null | undefined): number {
  if (!municipalityCode) return 0;
  return NJ_MUNICIPAL_RETAIL_BPS_BY_CODE[municipalityCode.toUpperCase()] ?? 0;
}
