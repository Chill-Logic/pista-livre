/**
 * The WhatsApp messages that tell someone the company paid them, sent by the
 * bot's number in private: the customer (a refund) and the partner (a payout).
 * Pure: the sender only fetches the data and the files.
 */

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** "Thiago Souza" → "Thiago". */
export function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/** A calendar date (midnight UTC) as dd/mm/aaaa. */
export function calendarDay(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

const greeting = (name: string) => (firstName(name) ? `Olá, ${firstName(name)}!` : "Olá!");

const filesLine = (files: number, what: string) =>
  files === 0 ? "" : files === 1 ? `Segue ${what}.` : `Seguem ${what}s.`;

export function reimbursementPaidText(input: {
  customerName: string;
  amount: number;
  paidAt: Date;
  reason: string | null;
  vehicle: string | null;
  receipts: number;
}): string {
  const reason = input.reason?.trim().replace(/\s+/g, " ");
  const about = reason ? ` (${reason.length > 80 ? `${reason.slice(0, 77)}…` : reason})` : "";
  const vehicle = input.vehicle ? ` do veículo ${input.vehicle}` : "";
  return [
    greeting(input.customerName),
    `Seu reembolso${vehicle}${about} de ${brl.format(input.amount)} foi pago em ${calendarDay(input.paidAt)}.`,
    filesLine(input.receipts, "o comprovante"),
    "Qualquer dúvida é só responder aqui.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function partnerPayoutPaidText(input: {
  partnerName: string;
  contractCode: string;
  amount: number;
  paidAt: Date;
  /** "novembro de 2026", one per month the payout closed (oldest first). */
  months: string[];
  statements: number;
  receipts: number;
}): string {
  const months =
    input.months.length <= 1
      ? (input.months[0] ?? "")
      : `${input.months.slice(0, -1).join(", ")} e ${input.months[input.months.length - 1]}`;
  const of = months ? ` de ${months}` : "";
  const attached = [
    input.statements ? (input.statements === 1 ? "o extrato" : "os extratos") : null,
    input.receipts ? (input.receipts === 1 ? "o comprovante" : "os comprovantes") : null,
  ].filter(Boolean);
  const plural = input.statements + input.receipts > 1;
  return [
    greeting(input.partnerName),
    `O repasse${of} do contrato ${input.contractCode} foi pago em ${calendarDay(input.paidAt)}: ${brl.format(input.amount)}.`,
    attached.length ? `${plural ? "Seguem" : "Segue"} ${attached.join(" e ")}.` : "",
    "Você também acompanha tudo na sua área do parceiro.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
