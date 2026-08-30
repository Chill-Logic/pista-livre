import { paymentPurposeLabel, ratePeriodLabel } from "./labels";

export interface ChargeDescriptionInput {
  purpose: string; // PaymentPurpose
  ratePeriod?: string | null; // used for RENT (ex.: "SEMANAL")
  vehicle: { brand: string; model: string; year: number; plate: string };
  code: string; // rental code (LOC-…)
  installmentLabel?: string | null; // ex.: "Parcela 1/3"
}

/**
 * Standard, human-readable charge description — always uppercase, one item per
 * line. Shown to staff (read-only) and sent to Asaas as the charge description:
 *
 *   ALUGUEL SEMANAL
 *   YAMAHA FACTOR 150 2026
 *   TUE9H03
 *   LOC-0001
 *
 * For caução the head reads "CAUÇÃO" (+ the installment label when parcelled).
 */
export function buildChargeDescription(input: ChargeDescriptionInput): string {
  const base =
    input.purpose === "RENT" && input.ratePeriod
      ? `${paymentPurposeLabel("RENT")} ${ratePeriodLabel(input.ratePeriod)}`
      : paymentPurposeLabel(input.purpose);
  const head = input.installmentLabel
    ? `${base} — ${input.installmentLabel}`
    : base;

  return [
    head,
    `${input.vehicle.brand} ${input.vehicle.model} ${input.vehicle.year}`,
    input.vehicle.plate,
    input.code,
  ]
    .map((line) => line.toUpperCase())
    .join("\n");
}
