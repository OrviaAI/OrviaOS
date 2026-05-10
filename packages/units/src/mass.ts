import Decimal from "decimal.js";
import { GRAMS_PER_AVOIRDUPOIS_OUNCE } from "./constants.js";

const G_PER_OZ = new Decimal(GRAMS_PER_AVOIRDUPOIS_OUNCE);

/** Retail plugin: persisted mass is integer milligrams. */
export function massMgToOuncesDecimal(massMg: bigint): Decimal {
  const grams = new Decimal(massMg.toString()).div(1000);
  return grams.div(G_PER_OZ);
}
