/** Medical patient retail exemption paths — constants subject to counsel review (§K.x). */
export interface NjMedicalTaxOverlayInput {
  /** When true, omit excise layers that counsel excludes for registered medical purchases. */
  medicalPatientVerified: boolean;
  /** Municipal retail add-ons may still apply depending on municipality ordinance. */
  municipalBasisPoints: number;
}

export interface NjMedicalTaxOverlayResult {
  applyStateRetailExciseWaiver: boolean;
  municipalBasisPoints: number;
  counselReviewRequired: boolean;
}

export function njMedicalRetailOverlay(
  input: NjMedicalTaxOverlayInput
): NjMedicalTaxOverlayResult {
  return {
    applyStateRetailExciseWaiver: input.medicalPatientVerified,
    municipalBasisPoints: input.municipalBasisPoints,
    counselReviewRequired: true,
  };
}
