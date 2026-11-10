import { ValidationError } from "@/core/shared/errors";
import type { DueChangeInput } from "@/core/rentals/due-change";
import type { RatePeriod } from "@/core/vehicles/vehicle.entity";

const PERIODS = ["DAILY", "WEEKLY", "MONTHLY"];

const intOrNull = (value: unknown) =>
  value === undefined || value === null || value === "" ? null : Number(value);

/** The new due rule, from the query (preview) or the body (POST). */
export function readDueChangeInput(source: Record<string, unknown>): DueChangeInput {
  const ratePeriod = String(source.ratePeriod ?? "").toUpperCase();
  if (!PERIODS.includes(ratePeriod)) {
    throw new ValidationError("Dados inválidos", { ratePeriod: "Escolha o ciclo" });
  }
  return {
    ratePeriod: ratePeriod as RatePeriod,
    weekday: intOrNull(source.weekday),
    monthDay: intOrNull(source.monthDay),
    rate: Number(source.rate),
    notBefore: source.notBefore ? String(source.notBefore) : null,
  };
}
