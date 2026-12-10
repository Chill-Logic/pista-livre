/**
 * The partner's monthly statement as a DOCUMENT (10/12/2026, the owner asked
 * for "um extrato bem profissional, tipo o da Localiza"): header, a dense
 * table per vehicle (description · days · value per day · amount), the
 * closing block (total, paid, balance) and short notes. ONE model for the
 * screen (webapp renders the rows) and the PDF (partner-statement/pdf-html),
 * for the staff and the partner — so the two never disagree.
 *
 * No `next/*` here (the AI tools use it too). Amounts come from the server
 * math (partner-payout / partner-account); nothing is computed twice.
 */
import type { AccountMonth, PartnerAccount } from "@/core/partners/partner-account";
import type {
  PartnerPayoutStatement,
  PayoutMaintenanceLine,
  PayoutPeriodKind,
  PayoutVehicleLine,
} from "@/core/partners/partner-payout";

export type StatementAudience = "staff" | "partner";

export interface StatementLine {
  /** EARN (+), DEDUCT (−) or INFO (no amount). */
  kind: "EARN" | "DEDUCT" | "INFO";
  description: string;
  /** Second line, smaller (rental, customer, dates). */
  detail: string | null;
  quantity: number | null;
  /** Unit of `quantity` ("dias"). */
  unitLabel: string | null;
  unitValue: number | null;
  /** Signed: + earns, − deducts; null for INFO. */
  amount: number | null;
}

export interface StatementVehicleBlock {
  title: string;
  plate: string;
  /** "No contrato 13/11 a 30/11 (18 dias)". */
  contractLabel: string;
  lines: StatementLine[];
  subtotal: number;
}

export interface StatementSummaryLine {
  label: string;
  detail: string | null;
  amount: number;
  /** Total lines (bold). */
  strong: boolean;
}

export type StatementStatusTone = "neutral" | "success" | "warning" | "danger";

export interface PartnerStatementDocument {
  audience: StatementAudience;
  company: { name: string; document: string | null };
  partner: { name: string; document: string | null };
  contract: { code: string; typeLabel: string; ruleText: string };
  month: { year: number; month: number; label: string; periodLabel: string };
  status: {
    code: AccountMonth["status"];
    label: string;
    tone: StatementStatusTone;
    /** "Vence 05/12/2026", "Venceu 05/12/2026", "Pago em 05/12/2026"… */
    detail: string | null;
  };
  closed: { at: string } | null;
  /** The "Fechamento" field, the same on screen and in the PDF. */
  closingLabel: string;
  draft: boolean;
  vehicles: StatementVehicleBlock[];
  summary: StatementSummaryLine[];
  payments: { paidAt: string; amount: number; total: number; notes: string | null }[];
  /** All maintenance of the month. For the partner: no payer, and the amount only when it came off his payout. */
  maintenances: { date: string; vehicle: string; description: string; payerLabel: string | null; amount: number | null; counted: boolean }[];
  notes: string[];
  issuedAt: string;
}

const money = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const br = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "UTC" });
const ddmm = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const cents = (n: number) => Math.round(n * 100) / 100;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const ACCOUNT_STATUS_LABELS: Record<AccountMonth["status"], string> = {
  RUNNING: "Mês em andamento",
  NO_PAYOUT: "Sem repasse",
  OPEN: "Repasse em aberto",
  PARTIAL: "Pago em parte",
  PAID: "Pago",
};

/**
 * What the partner may see (owner, 10/12/2026): EVERY maintenance of his
 * vehicles — that it happened matters, not who paid — but nothing about
 * reimbursement requests (who paid, whether it is being reimbursed).
 */
export function partnerSafeStatement(s: PartnerPayoutStatement): PartnerPayoutStatement {
  return {
    ...s,
    vehicles: s.vehicles.map((v) => ({
      ...v,
      maintenances: v.maintenances.map((m): PayoutMaintenanceLine => ({ ...m, payer: "COMPANY" })),
    })),
    warnings: s.warnings.filter((w) => !/reembolso/i.test(w)),
  };
}

const PAYER_LABEL: Record<string, string> = {
  COMPANY: "Empresa",
  CUSTOMER_REIMBURSED: "Locatário, reembolsado pela empresa",
  CUSTOMER_PENDING: "Locatário, reembolso em análise",
  CUSTOMER_NOT_REIMBURSED: "Locatário",
};

const INFO_PERIODS: Partial<Record<PayoutPeriodKind, (next: string) => string>> = {
  PAID_LATER: (next) => `Pagos depois: entram no repasse do mês em que foram pagos (${next})`,
  UPCOMING: () => "Ainda não venceram: entram no repasse do mês em que forem pagos",
  UNPAID: () => "Em aberto: o locatário ainda não pagou; entram quando forem pagos",
  WAIVED: () => "Abonados ou sem cobrança: não geram repasse",
  DISCOUNT: () => "Quitados só com desconto: não houve recebimento, não geram repasse",
};

function vehicleBlock(s: PartnerPayoutStatement, v: PayoutVehicleLine, audience: StatementAudience, fixedPayout: number, adminFeePercent: number): StatementVehicleBlock {
  const lines: StatementLine[] = [];
  const unit = cents(fixedPayout / s.daysInMonth);
  const monthName = s.monthLabel.split(" de ")[0];
  for (const r of v.rentals) {
    const who = audience === "partner" ? r.customerName : `${r.code} · ${r.customerName}`;
    const paidPeriods = r.periods.filter((p) => p.kind === "PAID").map((p) => (p.days === 1 ? ddmm(p.from) : `${ddmm(p.from)} a ${ddmm(p.through)}`));
    if (s.mode === "FIXED") {
      if (r.paidDays > 0) {
        lines.push({
          kind: "EARN",
          description: `Dias de ${monthName} locados e pagos`,
          detail: `${who} · ${paidPeriods.join(", ")}`,
          quantity: r.paidDays,
          unitLabel: "dias",
          unitValue: unit,
          amount: cents(r.value - r.lateValue),
        });
      }
      if (r.latePaidDays > 0) {
        const late = r.periods.filter((p) => p.kind === "LATE").map((p) => (p.days === 1 ? ddmm(p.from) : `${ddmm(p.from)} a ${ddmm(p.through)}`));
        lines.push({
          kind: "EARN",
          description: "Dias de meses anteriores pagos neste mês",
          detail: `${who} · ${late.join(", ")}`,
          quantity: r.latePaidDays,
          unitLabel: "dias",
          unitValue: null,
          amount: r.lateValue,
        });
      }
    } else if (r.received > 0) {
      lines.push({
        kind: "INFO",
        description: "Aluguel recebido no mês",
        detail: `${who} · ${money(r.received)}`,
        quantity: null,
        unitLabel: null,
        unitValue: null,
        amount: null,
      });
    }
    for (const p of r.periods) {
      const text = INFO_PERIODS[p.kind];
      if (!text) continue;
      lines.push({
        kind: "INFO",
        description: text("mês seguinte"),
        detail: `${who} · ${p.days === 1 ? ddmm(p.from) : `${ddmm(p.from)} a ${ddmm(p.through)}`}`,
        quantity: p.days,
        unitLabel: "dias",
        unitValue: null,
        amount: null,
      });
    }
  }
  if (!v.rentals.length) {
    lines.push({
      kind: "INFO",
      description: "Veículo parado: sem locação no mês",
      detail: null,
      quantity: v.contractDays,
      unitLabel: "dias",
      unitValue: null,
      amount: null,
    });
  }
  if (s.mode !== "FIXED" && v.gross) {
    lines.push({ kind: "EARN", description: "Parte do parceiro", detail: null, quantity: null, unitLabel: null, unitValue: null, amount: v.gross });
  }
  if (v.fee) {
    lines.push({
      kind: "DEDUCT",
      description: adminFeePercent ? `Taxa da empresa (${adminFeePercent.toLocaleString("pt-BR")}%)` : "Taxa da empresa",
      detail: null,
      quantity: null,
      unitLabel: null,
      unitValue: null,
      amount: -v.fee,
    });
  }
  if (v.maintenanceShare) {
    lines.push({
      kind: "DEDUCT",
      description: "Manutenção (parte do proprietário)",
      detail: `Manutenção paga pela empresa no mês: ${money(v.maintenanceCost)}`,
      quantity: null,
      unitLabel: null,
      unitValue: null,
      amount: -v.maintenanceShare,
    });
  }
  const contractLabel = `${plural(v.contractDays, "dia", "dias")} no contrato em ${monthName}`;
  return { title: v.label, plate: v.plate, contractLabel, lines, subtotal: v.net };
}

export interface DocumentHeader {
  company: { name: string; document: string | null };
  partner: { name: string; document: string | null };
  contract: { code: string; typeLabel: string; fixedPayout: number | null; adminFeePercent: number | null };
  today: Date;
  issuedAt: Date;
}

export function partnerStatementDocument(
  account: PartnerAccount,
  month: AccountMonth,
  header: DocumentHeader,
  audience: StatementAudience,
): PartnerStatementDocument {
  const s = audience === "partner" ? partnerSafeStatement(month.statement) : month.statement;
  const vehicles = s.vehicles.map((v) => vehicleBlock(s, v, audience, header.contract.fixedPayout ?? 0, header.contract.adminFeePercent ?? 0));

  const summary: StatementSummaryLine[] = [];
  summary.push({ label: "Repasse dos veículos", detail: plural(s.vehicles.length, "veículo", "veículos"), amount: s.totals.subtotal, strong: false });
  for (const a of s.adjustments) {
    summary.push({
      label: `Ajuste de ${a.monthLabel}`,
      detail: "Mês já pago, recalculado depois (ex.: baixa corrigida); o mês pago não muda",
      amount: a.amount,
      strong: false,
    });
  }
  if (s.totals.carryIn) {
    summary.push({ label: "Saldo a descontar de meses anteriores", detail: "Descontos maiores que o repasse de meses anteriores", amount: -s.totals.carryIn, strong: false });
  }
  const running = month.status === "RUNNING";
  summary.push({ label: running ? "Repasse até hoje (parcial)" : "Total a repassar", detail: null, amount: s.totals.payout, strong: true });
  const payments = month.allocations.map((a) => ({
    paidAt: br(a.paidAt),
    amount: a.amount,
    total: a.total,
    notes: account.payments.find((p) => p.id === a.paymentId)?.notes ?? null,
  }));
  if (!running) {
    for (const p of payments) {
      summary.push({
        label: `Pago em ${p.paidAt}`,
        detail: p.total !== p.amount ? `Parte de um pagamento de ${money(p.total)}` : null,
        amount: -p.amount,
        strong: false,
      });
    }
    summary.push({ label: month.missing > 0 ? "Saldo em aberto" : "Saldo", detail: null, amount: month.missing, strong: true });
  }
  if (s.totals.carryOut) {
    summary.push({ label: "Fica para descontar no próximo mês", detail: "Os descontos passaram do repasse", amount: s.totals.carryOut, strong: false });
  }

  const statusDetail =
    month.status === "PAID"
      ? `Pago em ${payments.at(-1)?.paidAt ?? ""}`.trim()
      : month.status === "RUNNING"
        ? `O mês termina em ${br(s.through)}; o valor cresce até lá`
        : month.dueDate
          ? `${month.overdue ? "Venceu" : "Vence"} em ${br(month.dueDate)}`
          : null;
  const tone: StatementStatusTone =
    month.status === "PAID" ? "success" : month.overdue ? "danger" : month.status === "OPEN" || month.status === "PARTIAL" ? "warning" : "neutral";

  const maintenances = s.vehicles.flatMap((v) =>
    v.maintenances.map((m) => {
      const counted = m.counted && v.maintenanceShare > 0;
      return {
        date: br(m.performedAt),
        vehicle: `${v.label} · ${v.plate}`,
        description: m.description ?? "Manutenção",
        payerLabel: audience === "partner" ? null : (PAYER_LABEL[m.payer] ?? "Empresa"),
        amount: audience === "partner" && !counted ? null : m.cost,
        counted,
      };
    }),
  );

  const notes = [
    s.rule,
    "Dias ainda não pagos pelo locatário não geram repasse até serem pagos; aí entram no mês em que o dinheiro chegar.",
    ...(maintenances.length && !s.vehicles.some((v) => v.maintenanceShare) ? ["As manutenções do mês não saem do repasse."] : []),
    ...(month.closed
      ? ["Mês fechado: os valores deste extrato não mudam mais. Uma correção posterior entra como ajuste no mês seguinte."]
      : month.status === "RUNNING"
        ? []
        : [`Aguardando o repasse: ainda entram aqui lançamentos de ${month.monthLabel} feitos depois (ex.: uma manutenção do mês registrada depois). O mês congela quando o repasse for registrado; daí em diante, uma correção vira ajuste no mês seguinte.`]),
    ...s.warnings,
  ];

  return {
    audience,
    company: header.company,
    partner: header.partner,
    contract: { code: header.contract.code, typeLabel: header.contract.typeLabel, ruleText: s.rule },
    month: { year: month.year, month: month.month, label: month.monthLabel, periodLabel: `${br(s.from)} a ${br(s.through)}` },
    status: { code: month.status, label: ACCOUNT_STATUS_LABELS[month.status], tone, detail: statusDetail },
    closed: month.closedAt ? { at: br(month.closedAt) } : null,
    closingLabel: month.closedAt
      ? `Mês fechado em ${br(month.closedAt)}`
      : month.status === "RUNNING"
        ? "Mês em andamento"
        : "Aguardando o repasse (congela quando ele for registrado)",
    draft: s.draft,
    vehicles,
    summary,
    payments,
    maintenances,
    notes,
    issuedAt: header.issuedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
  };
}
