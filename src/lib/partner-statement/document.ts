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
  PayoutPeriod,
  PayoutPeriodKind,
  PayoutVehicleLine,
} from "@/core/partners/partner-payout";

export type StatementAudience = "staff" | "partner";

export interface StatementLine {
  /**
   * EARN (+), DEDUCT (−), INFO (no amount) or FORECAST: not paid yet, the
   * amount is what it will add when paid — shown apart, never in a total.
   */
  kind: "EARN" | "DEDUCT" | "INFO" | "FORECAST";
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
  closingLabel: string | null;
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
const daysInMonthUTC = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();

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

const MONTH_NAMES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const monthNameOf = (d: Date) => MONTH_NAMES[d.getUTCMonth()];

/** Short labels of the days that don't earn now (owner: no text pollution). */
const INFO_PERIODS: Partial<Record<PayoutPeriodKind, (p: PayoutPeriod) => string>> = {
  PAID_LATER: (p) => (p.ref ? `Pagos em ${monthNameOf(p.ref)}` : "Pagos no mês seguinte"),
  FORECAST_LATER: (p) => (p.ref ? `Previsto para ${monthNameOf(p.ref)} · vence ${ddmm(p.ref)}` : "Previsto para o mês seguinte"),
  UPCOMING: () => "A vencer",
  UNPAID: (p) => (p.ref ? `Em atraso · venceu ${ddmm(p.ref)}` : "Em atraso"),
  WAIVED: () => "Abonados ou sem cobrança",
  DISCOUNT: () => "Pagos só com desconto",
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
          description: "Pagos",
          detail: `${who} · ${paidPeriods.join(", ")}`,
          quantity: r.paidDays,
          unitLabel: "dias",
          unitValue: unit,
          amount: cents(r.value - r.lateValue),
        });
      }
      if (r.latePaidDays > 0) {
        const latePeriods = r.periods.filter((p) => p.kind === "LATE");
        const late = latePeriods.map((p) => (p.days === 1 ? ddmm(p.from) : `${ddmm(p.from)} a ${ddmm(p.through)}`));
        const lateMonths = [...new Set(latePeriods.map((p) => monthNameOf(p.from)))].join(" e ");
        lines.push({
          kind: "EARN",
          description: "Pagos",
          detail: `${who} · ${late.join(", ")}${lateMonths ? ` (de ${lateMonths})` : ""}`,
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
    const forecastByCharge = new Map<number, { line: StatementLine; from: Date }>();
    const span = (p: PayoutPeriod) => (p.days === 1 ? ddmm(p.from) : `${ddmm(p.from)} a ${ddmm(p.through)}`);
    // In date order: overdue, then one line per charge still to come in the
    // month (weekly: one per week), so the partner sees how many times the
    // customer still pays.
    for (const p of r.periods) {
      if (p.kind !== "FORECAST" && p.kind !== "FORECAST_LATE") {
        const text = INFO_PERIODS[p.kind];
        if (!text) continue;
        lines.push({
          kind: "INFO",
          description: text(p),
          detail: `${who} · ${span(p)}`,
          quantity: p.days,
          unitLabel: "dias",
          unitValue: null,
          amount: null,
        });
        continue;
      }
      const own = Date.UTC(p.from.getUTCFullYear(), p.from.getUTCMonth(), 1);
      const value = s.mode === "FIXED" ? cents(fixedPayout / daysInMonthUTC(p.from)) : null;
      // From the exact value per day (as the payout counts it), not the rounded one shown.
      const amount = value == null ? null : cents((fixedPayout / daysInMonthUTC(p.from)) * p.days * (1 - adminFeePercent / 100));
      // One charge = one line, even when it covers two months (the days of
      // each month are worth a different value per day).
      const key = p.ref ? p.ref.getTime() : -1;
      const same = forecastByCharge.get(key);
      if (same) {
        same.line.quantity = (same.line.quantity ?? 0) + p.days;
        if (same.line.unitValue !== value) same.line.unitValue = null;
        same.line.amount = same.line.amount == null || amount == null ? null : cents(same.line.amount + amount);
        same.line.detail = `${who} · ${ddmm(same.from)} a ${ddmm(p.through)}`;
        continue;
      }
      const line: StatementLine = {
        kind: "FORECAST",
        description: p.ref ? `Previsto · vence ${ddmm(p.ref)}` : "Previsto · diárias",
        detail: `${who} · ${span(p)}${own < Date.UTC(s.from.getUTCFullYear(), s.from.getUTCMonth(), 1) ? ` (de ${monthNameOf(p.from)})` : ""}`,
        quantity: p.days,
        unitLabel: "dias",
        unitValue: value,
        amount,
      };
      lines.push(line);
      forecastByCharge.set(key, { line, from: p.from });
    }
  }
  if (!v.rentals.length) {
    lines.push({
      kind: "INFO",
      description: "Sem locação no mês",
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
      description: "Manutenção",
      detail: `Custo no mês: ${money(v.maintenanceCost)}`,
      quantity: null,
      unitLabel: null,
      unitValue: null,
      amount: -v.maintenanceShare,
    });
  }
  const contractLabel = `${plural(v.contractDays, "dia", "dias")} no contrato em ${monthName}`;
  for (const l of lines) if (l.unitLabel === "dias" && l.quantity === 1) l.unitLabel = "dia";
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
  const running = month.status === "RUNNING";
  // The running month with nothing else in the closing block would repeat the same number.
  if (!running || s.adjustments.length || s.totals.carryIn) {
    summary.push({ label: "Repasse dos veículos", detail: plural(s.vehicles.length, "veículo", "veículos"), amount: s.totals.subtotal, strong: false });
  }
  for (const a of s.adjustments) {
    summary.push({
      label: `Ajuste de ${a.monthLabel}`,
      detail: null,
      amount: a.amount,
      strong: false,
    });
  }
  if (s.totals.carryIn) {
    summary.push({ label: "Desconto de meses anteriores", detail: null, amount: -s.totals.carryIn, strong: false });
  }
  summary.push({ label: running ? "Recebido até hoje" : "Total a repassar", detail: null, amount: s.totals.payout, strong: true });
  const forecast = s.totals.forecast ?? 0;
  if (running && forecast > 0) {
    summary.push({ label: "Previsto até o fim do mês", detail: null, amount: forecast, strong: false });
    summary.push({ label: "Total previsto do mês", detail: null, amount: cents(s.totals.payout + forecast), strong: true });
  }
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
    summary.push({ label: "Fica para descontar no próximo mês", detail: null, amount: s.totals.carryOut, strong: false });
  }

  const statusDetail =
    month.status === "PAID"
      ? `Pago em ${payments.at(-1)?.paidAt ?? ""}`.trim()
      : month.status === "RUNNING"
        ? `Até ${br(s.through)}`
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
    ...(vehicles.some((v) => v.lines.some((l) => l.kind === "FORECAST" || l.description.startsWith("Previsto")))
      ? ["Previsto: entra no repasse quando o locatário pagar."]
      : []),
    ...(maintenances.length && !s.vehicles.some((v) => v.maintenanceShare) ? ["As manutenções não saem do repasse."] : []),
    ...(month.closed ? ["Mês fechado: correções entram como ajuste no mês seguinte."] : []),
    // The running month and the draft already show at the top.
    ...s.warnings.filter((w) => !/ainda está correndo|rascunho/i.test(w)),
  ];

  return {
    audience,
    company: header.company,
    partner: header.partner,
    contract: { code: header.contract.code, typeLabel: header.contract.typeLabel, ruleText: s.rule },
    month: { year: month.year, month: month.month, label: month.monthLabel, periodLabel: `${br(s.from)} a ${br(s.through)}` },
    status: { code: month.status, label: ACCOUNT_STATUS_LABELS[month.status], tone, detail: statusDetail },
    closed: month.closedAt ? { at: br(month.closedAt) } : null,
    closingLabel: month.closedAt ? `Fechado em ${br(month.closedAt)}` : month.status === "RUNNING" ? null : "Em aberto",
    draft: s.draft,
    vehicles,
    summary,
    payments,
    maintenances,
    notes,
    issuedAt: header.issuedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
  };
}
