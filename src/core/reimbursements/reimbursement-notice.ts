/**
 * The text of the "Reembolso pedido" notice (bell, push and the WhatsApp
 * group), pure so it is tested. Never says the pix key was "validated": a
 * lay reader takes it as "the pix was already sent".
 */
export interface ReimbursementNoticeInput {
  customerName: string | null;
  rentalCode: string | null;
  plate: string | null;
  amount: number;
  reason: string;
  files: number;
  maintenance: { performedAt: Date; services: string[] } | null;
}

const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");

export function reimbursementRequestedBody(input: ReimbursementNoticeInput): string {
  const head = [input.customerName ?? "Um cliente", input.rentalCode, input.plate, money(input.amount)]
    .filter(Boolean)
    .join(" · ");
  const reason = input.reason.trim().replace(/\s+/g, " ");
  const quoted = reason.length > 160 ? `${reason.slice(0, 157)}…` : reason;
  const files =
    input.files === 0 ? "sem anexos" : input.files === 1 ? "1 anexo" : `${input.files} anexos`;
  const link = input.maintenance
    ? `Manutenção vinculada: ${day(input.maintenance.performedAt)}${input.maintenance.services.length ? ` · ${input.maintenance.services.join(", ")}` : ""}`
    : "Sem manutenção vinculada";
  return [head, `"${quoted}" · ${files}`, link].join("\n");
}

/** Requests still waiting for analysis after this long go in the morning digest. */
export const STALE_REIMBURSEMENT_HOURS = 24;
