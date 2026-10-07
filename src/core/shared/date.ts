// The app runs on servers set to UTC, but "today" is a Brazilian business day.
// Anything that asks "what day is it?" (and not "what instant is it?") must go
// through here, or a request at 22h BRT would already be answered with tomorrow.
const TZ = "America/Sao_Paulo";

export interface CalendarParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

/** The calendar day an instant falls on, in Brasília time. */
export function calendarPartsInBrasilia(reference: Date = new Date()): CalendarParts {
  // "en-CA" formats as YYYY-MM-DD, which parses without locale guesswork.
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(reference)
    .split("-")
    .map(Number);

  return { year, month, day };
}

/** Hoje em Brasília como ISO date (YYYY-MM-DD) — default de inputs de data. */
export function todayISOInBrasilia(reference: Date = new Date()): string {
  const { year, month, day } = calendarPartsInBrasilia(reference);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Hoje em Brasília como DATA DE CALENDÁRIO (meia-noite UTC) — comparável com as
 * datas que o banco guarda assim (vencimento, parcela, validade). Usar
 * `new Date()` aqui faria o sistema virar o dia às 21h, três horas antes da
 * locadora.
 */
export function todayCalendarInBrasilia(reference: Date = new Date()): Date {
  const { year, month, day } = calendarPartsInBrasilia(reference);
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Instante como carimbo compacto `YYYYMMDDHHmmss` em Brasília — prefixo dos
 * nomes de arquivo exportados, para ordenarem sozinhos e dizerem ao operador
 * (que está no fuso de Brasília) exatamente quando aquela planilha saiu.
 */
export function stampInBrasilia(reference: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(reference);

  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "00";

  // "24" aparece à meia-noite em alguns runtimes com hour12:false.
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}${get("month")}${get("day")}${hour}${get("minute")}${get("second")}`;
}
