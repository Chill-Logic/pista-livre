const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

/** Currency in Brazilian reais (e.g. "R$ 450,00"). */
export function formatCurrency(value: number): string {
  return BRL.format(value);
}

/**
 * Amount due today for a charge: original principal + accrued fine/interest
 * (multa/juros the provider adds after the due date — what the pix QR charges).
 * `surcharge` is 0 before the due date, so `total` equals the principal then.
 */
export function chargeAmountDue(
  principal: number,
  interestValue?: number | null,
): { total: number; surcharge: number } {
  const surcharge = interestValue && interestValue > 0 ? interestValue : 0;
  return { total: principal + surcharge, surcharge };
}

// The app runs on servers set to UTC (Docker/Railway), but the audience is in
// Brazil. Timestamps are real instants → render in Brasília time. Calendar dates
// (startDate, dueDate, CNH validity) are stored at midnight UTC and carry no
// time-of-day → render in UTC so the day never shifts under a −3 offset.
const TZ = "America/Sao_Paulo";

/** Instant → date, Brasília time (e.g. "29/08/2026"). For timestamps. */
export function formatDate(value: Date | string): string {
  return new Date(value).toLocaleDateString("pt-BR", { timeZone: TZ });
}

/** Instant → date + time, Brasília time (e.g. "29/08/2026 14:03"). */
export function formatDateTime(value: Date | string): string {
  return new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TZ,
  });
}

/** Calendar date stored at midnight UTC → formatted in UTC (no day shift). */
export function formatCalendarDate(value: Date | string): string {
  return new Date(value).toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

/** Human-readable file size, pt-BR (e.g. "1,4 MB"). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${units[unit]}`;
}
