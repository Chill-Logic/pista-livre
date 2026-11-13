import { isValidCpf, onlyDigits } from "@/core/shared/cpf";

/**
 * What a typed search "looks like" before any text search: a plate, a rental
 * code, a CPF, a phone, an e-mail, money, a day or a pix id. Each recognized
 * pattern becomes a direct lookup ("Atalho") on top of the text results.
 * Pure: no database, no clock (the year of "22/07" comes from `today`).
 */
export type SearchPattern =
  | { kind: "plate"; value: string }
  | { kind: "rentalCode"; value: string }
  | { kind: "cpf"; value: string }
  | { kind: "phone"; value: string }
  | { kind: "email"; value: string }
  | { kind: "amount"; value: number }
  | { kind: "date"; dates: string[]; label: string }
  | { kind: "e2e"; value: string };

/** Old (ABC1234) or Mercosul (ABC1D23). */
const PLATE = /^[A-Z]{3}\d[A-Z0-9]\d{2}$/;
const RENTAL_CODE = /^LOC-?([A-Z0-9]{4,})$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Pix end-to-end id: E + 31 letters/digits (ISPB, date, sequence). */
const E2E = /^E[0-9A-Z]{31}$/;
/**
 * Money only with a sign of money: "R$ 130", "130,16", "1.234,56". A bare
 * "2026" or "450" is text (a year, a model), never a value.
 */
const MONEY_WITH_SYMBOL = /^R\$\s*(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/i;
const MONEY_WITH_CENTS = /^(\d{1,3}(?:\.\d{3})*|\d+),(\d{1,2})$/;
const DATE = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/;

const pad = (n: number) => String(n).padStart(2, "0");

function isRealDay(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= last;
}

function parseMoney(text: string): number | null {
  const match = MONEY_WITH_SYMBOL.exec(text) ?? MONEY_WITH_CENTS.exec(text);
  if (!match) return null;
  const whole = Number(match[1].replaceAll(".", ""));
  const cents = match[2] ? Number(match[2].padEnd(2, "0")) : 0;
  const value = whole + cents / 100;
  return value > 0 ? Math.round(value * 100) / 100 : null;
}

/**
 * "22/07" has no year: the day in this year and in the last one (what
 * happened on the 22nd of July is usually recent — a due date can also be
 * next year's, so that one too). "22/07/26" = 2026.
 */
function parseDate(text: string, today: { year: number }): { dates: string[]; label: string } | null {
  const match = DATE.exec(text);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const rawYear = match[3];
  const years = rawYear
    ? [rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear)]
    : [today.year, today.year - 1, today.year + 1];
  const dates = years
    .filter((year) => isRealDay(year, month, day))
    .map((year) => `${year}-${pad(month)}-${pad(day)}`);
  if (dates.length === 0) return null;
  const label = rawYear ? `${pad(day)}/${pad(month)}/${years[0]}` : `${pad(day)}/${pad(month)}`;
  return { dates, label };
}

/** Phone: 10–11 digits with a real DDD (11–99), optionally with the 55 in front. */
function parsePhone(digits: string): string | null {
  const local = digits.length >= 12 && digits.startsWith("55") ? digits.slice(2) : digits;
  if (local.length !== 10 && local.length !== 11) return null;
  const ddd = Number(local.slice(0, 2));
  if (ddd < 11 || ddd > 99 || local[2] === "0") return null;
  if (local.length === 11 && local[2] !== "9") return null;
  return local;
}

/** Only digits and the usual separators (so "Rua 12345678901" is not a CPF). */
const LOOKS_NUMERIC = /^[\d\s.\-()/+]+$/;

export function detectSearchPatterns(raw: string, today: { year: number }): SearchPattern[] {
  const text = raw.trim();
  if (!text) return [];
  const patterns: SearchPattern[] = [];
  const upper = text.toUpperCase();
  const compact = upper.replace(/[\s-]/g, "");

  if (PLATE.test(compact)) patterns.push({ kind: "plate", value: compact });

  const code = RENTAL_CODE.exec(upper.replace(/\s/g, ""));
  if (code) patterns.push({ kind: "rentalCode", value: `LOC-${code[1]}` });

  if (EMAIL.test(text)) patterns.push({ kind: "email", value: text.toLowerCase() });

  if (E2E.test(upper)) patterns.push({ kind: "e2e", value: upper });

  const money = parseMoney(text);
  if (money !== null) patterns.push({ kind: "amount", value: money });

  const date = parseDate(text, today);
  if (date) patterns.push({ kind: "date", ...date });

  if (LOOKS_NUMERIC.test(text) && !date) {
    const digits = onlyDigits(text);
    if (digits.length === 11 && isValidCpf(digits)) patterns.push({ kind: "cpf", value: digits });
    // A number with the CPF mask is a CPF; bare 11 digits may be either.
    const cpfMasked = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(text);
    const phone = cpfMasked ? null : parsePhone(digits);
    if (phone) patterns.push({ kind: "phone", value: phone });
  }

  return patterns;
}

/** How the "Atalho" header calls each pattern. */
export function patternLabel(pattern: SearchPattern): string {
  switch (pattern.kind) {
    case "plate":
      return `Placa ${pattern.value.slice(0, 3)}-${pattern.value.slice(3)}`;
    case "rentalCode":
      return `Locação ${pattern.value}`;
    case "cpf":
      return "CPF";
    case "phone":
      return "Telefone";
    case "email":
      return "E-mail";
    case "amount":
      return `Valor R$ ${pattern.value.toFixed(2).replace(".", ",")}`;
    case "date":
      return `Dia ${pattern.label}`;
    case "e2e":
      return "Pix (E2E)";
  }
}
