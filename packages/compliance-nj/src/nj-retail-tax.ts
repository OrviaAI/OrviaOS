import Decimal from "decimal.js";

/** Integer representation: 6625 / 1_000_000 = 0.006625 — NO: use explicit rate 6.625% = 6625 ten-thousandths of a percent → divide by 100_000 for decimal rate. */
export const NJ_STATE_MICRO_BASIS = 6625;

export interface NjRetailTaxLineInput {
  taxableAmountCents: bigint;
  municipalBasisPoints?: number;
  /** Lawyer-validates: SEEF at retail receipt — default 0 (wholesale-level fee). */
  seefRetailLineCents?: bigint;
}

export interface NjRetailTaxLineResult {
  stateSalesTaxCents: bigint;
  municipalTaxCents: bigint;
  seefRetailLineCents: bigint;
  totalTaxCents: bigint;
}

/** Half-up to integer cents for a single line (§K.3 LINE_HALF_UP). */
function halfUpToCents(d: Decimal): bigint {
  return BigInt(d.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0));
}

/**
 * Retail POS tax snapshot — excludes wholesale Social Equity Excise Fee unless counsel mandates retail passthrough.
 */
export function computeNjRetailTaxLine(input: NjRetailTaxLineInput): NjRetailTaxLineResult {
  const base = new Decimal(input.taxableAmountCents.toString());
  const stateRate = new Decimal(NJ_STATE_MICRO_BASIS).div(100000);
  const stateSalesTaxCents = halfUpToCents(base.mul(stateRate));

  const muniBp = input.municipalBasisPoints ?? 0;
  const municipalTaxCents =
    muniBp > 0
      ? halfUpToCents(base.mul(new Decimal(muniBp).div(10000)))
      : 0n;

  const seefRetailLineCents = input.seefRetailLineCents ?? 0n;

  const totalTaxCents = stateSalesTaxCents + municipalTaxCents + seefRetailLineCents;

  return {
    stateSalesTaxCents,
    municipalTaxCents,
    seefRetailLineCents,
    totalTaxCents,
  };
}
