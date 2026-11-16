// Dias em que um vencimento não deve cair: domingo e feriado NACIONAL. Datas
// são de calendário (meia-noite UTC), como o banco guarda vencimento.

const DAY_MS = 86_400_000;

/** Feriados nacionais de data fixa (mm-dd) — Leis 662/1949, 6.802/1980, 14.759/2023. */
const FIXED_HOLIDAYS = new Set([
  "01-01", // Confraternização Universal
  "04-21", // Tiradentes
  "05-01", // Dia do Trabalho
  "09-07", // Independência
  "10-12", // Nossa Senhora Aparecida
  "11-02", // Finados
  "11-15", // Proclamação da República
  "11-20", // Consciência Negra
  "12-25", // Natal
]);

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Feriado nacional. Móvel, só a Sexta-feira Santa: Carnaval e Corpus Christi
 * são ponto facultativo pela lei federal, não feriado.
 */
export function isNationalHoliday(day: Date): boolean {
  const key = day.toISOString().slice(5, 10);
  if (FIXED_HOLIDAYS.has(key)) return true;
  const goodFriday = new Date(easterSunday(day.getUTCFullYear()).getTime() - 2 * DAY_MS);
  return goodFriday.toISOString().slice(0, 10) === day.toISOString().slice(0, 10);
}

/** Domingo ou feriado nacional — dia em que vencimento não cai. */
export function isNonDueDay(day: Date): boolean {
  return day.getUTCDay() === 0 || isNationalHoliday(day);
}

/**
 * Onde um vencimento cai (regra do dono, 2026-11-15): o próprio dia, ou o
 * ÚLTIMO dia anterior que não é domingo nem feriado nacional. Antes empurrava
 * para frente; mas o Asaas falha em notificar em feriado e o cliente acabava
 * pagando multa/juros à toa — vencer no dia útil anterior evita isso. Só o
 * vencimento anda: a vigência (referenceDate) segue a data original.
 */
export function dueDayFor(day: Date): Date {
  let d = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  for (let i = 0; i < 7 && isNonDueDay(d); i += 1) d = new Date(d.getTime() - DAY_MS);
  return d;
}

/** O próprio dia, ou o próximo que não é domingo nem feriado nacional. */
export function nextDueDay(day: Date): Date {
  let d = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  for (let i = 0; i < 7 && isNonDueDay(d); i += 1) d = new Date(d.getTime() + DAY_MS);
  return d;
}
