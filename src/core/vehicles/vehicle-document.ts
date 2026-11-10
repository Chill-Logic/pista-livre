/**
 * Reading the vehicle's registration (CRLV / CRLV-e) to prefill the form.
 * Pure rules: the AI reads, these check what it read. A field that fails a
 * check is still returned, flagged for the operator to compare with the paper.
 */

/** Old (ABC1234) or Mercosul (ABC1D23). */
const PLATE = /^[A-Z]{3}\d[A-Z0-9]\d{2}$/;
/** Brazilian VIN: 17 chars, alphanumeric without I, O and Q. */
const CHASSIS = /^[A-HJ-NPR-Z0-9]{17}$/;

const RENAVAM_WEIGHTS = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3];
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
const VIN_VALUES: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
  S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};

export function normalizePlate(value: string): string {
  return value.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

export function isValidPlate(plate: string): boolean {
  return PLATE.test(plate);
}

export function normalizeChassis(value: string): string {
  return value.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

export function isValidChassis(chassis: string): boolean {
  return CHASSIS.test(chassis);
}

/**
 * The VIN check digit (9th char). Mandatory in North America, not for every
 * Brazilian manufacturer: a miss means "confira", never "inválido".
 */
export function chassisCheckDigitMatches(chassis: string): boolean {
  if (!isValidChassis(chassis)) return false;
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const ch = chassis[i];
    sum += (/\d/.test(ch) ? Number(ch) : VIN_VALUES[ch]) * VIN_WEIGHTS[i];
  }
  const digit = sum % 11;
  return chassis[8] === (digit === 10 ? "X" : String(digit));
}

/**
 * RENAVAM with its check digit (Módulo 11 over the first 10 digits, right to
 * left). Old 9-digit numbers are zero-padded to 11, as Denatran does.
 */
export function isValidRenavam(value: string): boolean {
  if (!/^\d{9,11}$/.test(value)) return false;
  const renavam = value.padStart(11, "0");
  const base = renavam.slice(0, 10).split("").reverse();
  const sum = base.reduce((total, d, i) => total + Number(d) * RENAVAM_WEIGHTS[i], 0);
  const digit = (sum * 10) % 11;
  return Number(renavam[10]) === (digit === 10 ? 0 : digit);
}

/** "VERMELHA" → "Vermelha" (the document prints everything in caps). */
export function titleCase(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/(^|[\s/-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** A four-digit year printed on the document, or null. */
export function documentYear(value: string): number | null {
  const year = Number(value.trim());
  return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
}

/** What the model read from the picture or PDF, as printed (strings). */
export interface VehicleDocumentReading {
  /** False when the file isn't a vehicle registration (or can't be read). */
  isVehicleDocument: boolean;
  plate: string;
  renavam: string;
  chassis: string;
  /** "MARCA/MODELO VERSÃO", as printed. */
  brandModel: string;
  manufactureYear: string;
  modelYear: string;
  color: string;
  /** ESPÉCIE / TIPO, as printed ("PASSAGEIRO MOTOCICLETA"). */
  speciesType: string;
  holderName: string;
  holderDocument: string;
  /** The catalogue item the model matched (id), "" when none fits. */
  catalogItemId: string;
  /** The system's vehicle type of the printed TIPO (id), "" when none fits. */
  vehicleTypeId: string;
  /** The system's category named as the printed ESPÉCIE (id), "" when none. */
  categoryId: string;
}

/** Fields the operator should compare with the paper. */
export type VehicleDocumentReview =
  | "plate"
  | "renavam"
  | "chassis"
  | "model"
  | "year"
  | "type"
  | "category";

/** Who is on the document, resolved against the company and the partners. */
export type VehicleDocumentHolder =
  | { kind: "company" }
  | { kind: "partner"; partnerId: string; name: string }
  | { kind: "unknown"; name: string; document: string };

/** The answer of POST /vehicles/read-document. */
export interface VehicleDocumentResult {
  /** Ready for the form: empty string = not read. */
  fields: {
    plate: string;
    renavam: string;
    chassis: string;
    color: string;
    /** Vehicle type (slug) and category of the system, when they matched. */
    typeSlug: string;
    categoryId: string | null;
    /** From the catalogue item, when one matched. */
    catalogItemId: string | null;
    brand: string;
    model: string;
    year: number | null;
  };
  /** As printed, for the screen to show when the catalogue didn't match. */
  document: {
    brandModel: string;
    manufactureYear: number | null;
    modelYear: number | null;
    speciesType: string;
  };
  titleHolder: VehicleDocumentHolder | null;
  review: VehicleDocumentReview[];
}
