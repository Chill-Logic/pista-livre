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
  PayoutAdjustment,
  PayoutChargeLine,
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

/**
 * One charge of the customer, as the owner checks it against Asaas (owner,
 * 10/12/2026: "não entendi nada desse extrato"): period, due day, rent (no
 * fine nor interest), what happened to it and what it gives the partner in
 * THIS month's payout.
 */
export interface StatementChargeRow {
  /** "01/12 a 07/12"; daily runs: "11/12 a 31/12 · 18 diárias". */
  period: string;
  /** "07/12"; null on a run of daily charges. */
  due: string | null;
  /** Rent of the charge (no fine nor interest). */
  amount: number;
  /** "Paga em 02/12", "Em atraso", "A vencer"… */
  situation: string;
  tone: StatementStatusTone;
  /** The partner's part this month (after the fee); null = nothing this month. */
  payout: number | null;
  /** The payout is a forecast (not paid yet): never in a total. */
  forecast: boolean;
  /** "4 de 7 dias", "entra em janeiro", "entra quando pagar"… */
  note: string | null;
}

export interface StatementRentalGroup {
  /** Staff: "LOC-… · Name"; partner: the name. */
  customer: string;
  charges: StatementChargeRow[];
}

export interface StatementVehicleBlock {
  title: string;
  plate: string;
  /** "No contrato 13/11 a 30/11 (18 dias)". */
  contractLabel: string;
  /** The customers' charges (new statements); empty on a month frozen before 10/12/2026 (see `lines`). */
  rentals: StatementRentalGroup[];
  /** Other lines: fee, maintenance, waived days; on old frozen months, also the day runs. */
  lines: StatementLine[];
  subtotal: number;
  /** What the forecast charges add when paid (after the fee). */
  forecast: number;
}

export interface StatementSummaryLine {
  label: string;
  detail: string | null;
  amount: number;
  /** Total lines (bold). */
  strong: boolean;
}

export type StatementStatusTone = "neutral" | "success" | "warning" | "danger";

export interface StatementAdjustmentRow {
  /** Staff: "LOC-… · Name"; partner: the name. "Outras correções" for the rest. */
  customer: string;
  /** "26/12 a 01/01"; null for the rest. */
  period: string | null;
  /** "Honda CG · ABC1D23". */
  vehicle: string | null;
  /** "Paga em 02/01 · 6 dias de dezembro". */
  detail: string | null;
  amount: number;
}

export interface StatementAdjustmentBlock {
  /** "Ajuste de dezembro de 2026". */
  title: string;
  rows: StatementAdjustmentRow[];
  total: number;
}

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
  /** The month in one sentence, on top (the owner reads this first). */
  headline: string;
  /** The "Fechamento" field, the same on screen and in the PDF. */
  closingLabel: string | null;
  draft: boolean;
  vehicles: StatementVehicleBlock[];
  /** Closed months that changed (a charge paid after the payout): each charge, ready to read. */
  adjustments: StatementAdjustmentBlock[];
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

const plDays = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;

/**
 * A charge → a row. Cash rule: the last column is the rent it brought into
 * this payout (or what it will bring); before it, the day-by-day count.
 */
function chargeRow(c: PayoutChargeLine, feeFactor: number, fixedMode: boolean, cashMode = false): StatementChargeRow & { key: string; raw: number } {
  const situation =
    c.state === "PAID"
      ? { text: c.paidAt ? `Paga em ${ddmm(c.paidAt)}` : "Paga", tone: "success" as const }
      : c.state === "PARTIAL"
        ? { text: `Paga em parte · falta ${money(cents(c.amount - c.paid))}`, tone: "warning" as const }
        : c.state === "OPEN"
          ? { text: "Em atraso", tone: "danger" as const }
          : c.state === "WAIVED"
            ? { text: "Abonada", tone: "neutral" as const }
            : { text: "A vencer", tone: "neutral" as const };
  if (cashMode) {
    const got = c.value > 0 ? cents(c.value) : null;
    const expected = got == null && c.forecastValue > 0 ? cents(c.forecastValue) : null;
    return {
      key: `${c.state}|${expected != null}`,
      raw: got ?? expected ?? 0,
      period: c.daily ? ddmm(c.start) : `${ddmm(c.start)} a ${ddmm(c.end)}`,
      due: ddmm(c.due),
      amount: c.amount,
      situation: situation.text,
      tone: situation.tone,
      payout: got ?? expected,
      forecast: expected != null,
      note: null,
    };
  }
  const countedRaw = fixedMode && c.value > 0 ? c.value * feeFactor : null;
  const forecastRaw = fixedMode && countedRaw == null && c.forecastValue > 0 ? c.forecastValue * feeFactor : null;
  const counted = countedRaw == null ? null : cents(countedRaw);
  const forecast = forecastRaw == null ? null : cents(forecastRaw);
  const notes: string[] = [];
  // The charge's whole length (its days in other months included).
  const total = c.daily ? 1 : Math.round((c.end.getTime() - c.start.getTime()) / 86_400_000) + 1;
  if (counted != null && c.countedDays < total) notes.push(`${c.countedDays} de ${plDays(total)}`);
  if (forecast != null) notes.push(c.forecastDays < total ? `previsto · ${c.forecastDays} de ${plDays(total)}` : "previsto");
  if (c.laterDays > 0) {
    const when = c.laterMonth ? monthNameOf(c.laterMonth) : "o mês seguinte";
    notes.push(`vence depois do repasse · entra como ajuste em ${when}`);
  }
  if (c.overdueDays > 0) notes.push("entra quando pagar");
  return {
    key: `${c.state}|${forecast != null}|${c.laterMonth?.getTime() ?? ""}|${c.overdueDays > 0}`,
    raw: countedRaw ?? forecastRaw ?? 0,
    period: c.daily ? ddmm(c.start) : `${ddmm(c.start)} a ${ddmm(c.end)}`,
    due: ddmm(c.due),
    amount: c.amount,
    situation: situation.text,
    tone: situation.tone,
    payout: counted ?? forecast,
    forecast: forecast != null,
    note: notes.join(" · ") || null,
  };
}

/** Daily charges: one row per run of days in the same situation (not 30 rows). */
function chargeRows(charges: PayoutChargeLine[], feeFactor: number, fixedMode: boolean, cashMode = false): StatementChargeRow[] {
  const out: (StatementChargeRow & { key: string; raw: number; first: Date; last: Date; count: number })[] = [];
  for (const c of charges) {
    const row = chargeRow(c, feeFactor, fixedMode, cashMode);
    const prev = out.at(-1);
    if (c.daily && prev && prev.count > 0 && prev.key === row.key && prev.due !== null) {
      prev.last = c.start;
      prev.count += 1;
      prev.amount = cents(prev.amount + row.amount);
      prev.raw += row.raw;
      prev.payout = prev.payout == null && row.payout == null ? null : cents(prev.raw);
      if (c.state === "PAID") prev.situation = row.situation;
      continue;
    }
    out.push({ ...row, first: c.start, last: c.start, count: c.daily ? 1 : 0 });
  }
  return out.map((r) => {
    const row: StatementChargeRow = {
      period: r.period,
      due: r.due,
      amount: r.amount,
      situation: r.situation,
      tone: r.tone,
      payout: r.payout,
      forecast: r.forecast,
      note: r.note,
    };
    return r.count > 1
      ? { ...row, period: `${ddmm(r.first)} a ${ddmm(r.last)} · ${r.count} diárias`, due: null, note: row.note?.replace(/\d+ de \d+ dias?( · )?/, "") || null }
      : row;
  });
}

function adjustmentBlock(a: PayoutAdjustment, audience: StatementAudience): StatementAdjustmentBlock {
  const monthName = a.monthLabel.split(" de ")[0];
  const rows: StatementAdjustmentRow[] = (a.items ?? []).map((it) => {
    if (it.key === "other") return { customer: "Outras correções", period: null, vehicle: null, detail: "manutenção, abono ou desconto", amount: it.amount };
    const days = Math.abs(it.days);
    const what = `${days} ${days === 1 ? "dia" : "dias"} de ${monthName}`;
    return {
      customer: audience === "partner" || !it.code ? (it.customerName ?? "") : `${it.code} · ${it.customerName}`,
      period: it.start && it.end ? (it.start.getTime() === it.end.getTime() ? ddmm(it.start) : `${ddmm(it.start)} a ${ddmm(it.end)}`) : null,
      vehicle: it.vehicle,
      detail: it.amount > 0 ? [it.paidAt ? `Paga em ${ddmm(it.paidAt)}` : null, what].filter(Boolean).join(" · ") : `Saiu: ${what}`,
      amount: it.amount,
    };
  });
  if (!rows.length) rows.push({ customer: `Recalculado depois do repasse`, period: null, vehicle: null, detail: null, amount: a.amount });
  return { title: `Ajuste de ${a.monthLabel}`, rows, total: a.amount };
}

function vehicleBlock(s: PartnerPayoutStatement, v: PayoutVehicleLine, audience: StatementAudience, fixedPayout: number, adminFeePercent: number): StatementVehicleBlock {
  const lines: StatementLine[] = [];
  const groups: StatementRentalGroup[] = [];
  const unit = cents(fixedPayout / s.daysInMonth);
  const monthName = s.monthLabel.split(" de ")[0];
  const feeFactor = 1 - adminFeePercent / 100;
  for (const r of v.rentals) {
    const who = audience === "partner" ? r.customerName : `${r.code} · ${r.customerName}`;
    if (r.charges) {
      if (r.charges.length) groups.push({ customer: who, charges: chargeRows(r.charges, feeFactor, s.mode === "FIXED", Boolean(v.cash)) });
      for (const p of r.periods.filter((x) => x.kind === "WAIVED" || x.kind === "DISCOUNT")) {
        lines.push({
          kind: "INFO",
          description: INFO_PERIODS[p.kind]?.(p) ?? "",
          detail: `${who} · ${p.days === 1 ? ddmm(p.from) : `${ddmm(p.from)} a ${ddmm(p.through)}`}`,
          quantity: p.days,
          unitLabel: p.days === 1 ? "dia" : "dias",
          unitValue: null,
          amount: null,
        });
      }
      if (s.mode !== "FIXED" && r.received > 0) {
        lines.push({ kind: "INFO", description: "Aluguel recebido no mês", detail: `${who} · ${money(r.received)}`, quantity: null, unitLabel: null, unitValue: null, amount: null });
      }
      continue;
    }
    // Cash rule without the charges (never in real data): the vehicle's lines say it all.
    if (v.cash) continue;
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
  if (v.cash) {
    // Cash rule, in the order of the math: cap (+ what earlier months miss) − what didn't come in.
    const c = v.cash;
    const running = s.partial;
    const window = `de ${ddmm(c.from)} a ${ddmm(c.through)}`;
    lines.push({ kind: "EARN", description: `Teto de ${monthName}`, detail: null, quantity: c.capDays, unitLabel: c.capDays === 1 ? "dia" : "dias", unitValue: unit, amount: c.cap });
    if (c.pendingIn > 0) {
      lines.push({ kind: "EARN", description: "Falta de meses anteriores", detail: null, quantity: null, unitLabel: null, unitValue: null, amount: c.pendingIn });
    }
    if (c.shortfall > 0) {
      lines.push({
        kind: "DEDUCT",
        description: running ? "Ainda não recebido" : "Aluguel não recebido",
        detail: running
          ? `Recebido até hoje: ${money(c.cash)}${c.cashForecast ? ` · a vencer até ${ddmm(c.through)}: ${money(c.cashForecast)}` : ""}`
          : `Recebido ${window}: ${money(c.cash)} · entra quando o locatário pagar`,
        quantity: null,
        unitLabel: null,
        unitValue: null,
        amount: -c.shortfall,
      });
    } else {
      lines.push({ kind: "INFO", description: `Aluguel recebido ${window}: ${money(c.cash)}`, detail: null, quantity: null, unitLabel: null, unitValue: null, amount: null });
    }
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
  return { title: v.label, plate: v.plate, contractLabel, rentals: groups, lines, subtotal: v.net, forecast: v.forecast ?? 0 };
}

function headlineOf(month: AccountMonth, s: PartnerPayoutStatement, forecast: number): string {
  const name = s.monthLabel.split(" de ")[0];
  const Name = name.charAt(0).toUpperCase() + name.slice(1);
  const due = month.dueDate ? br(month.dueDate) : null;
  if (month.status === "RUNNING") {
    const got = `${Name}: ${money(s.totals.payout)} já recebidos dos locatários.`;
    return forecast > 0
      ? `${got} Se todos pagarem em dia, o repasse do mês fica em ${money(cents(s.totals.payout + forecast))}${due ? ` (vence ${due})` : ""}.`
      : got;
  }
  if (month.status === "NO_PAYOUT") return `${Name}: nada a repassar.`;
  if (month.status === "PAID") return `Repasse de ${name}: ${money(month.payout)}, pago.`;
  const when = due ? ` (${month.overdue ? "venceu" : "vence"} ${due})` : "";
  return month.paid > 0
    ? `Repasse de ${name}: ${money(month.payout)}. Pago ${money(month.paid)}, falta ${money(month.missing)}${when}.`
    : `Repasse de ${name}: ${money(month.payout)} a pagar${when}.`;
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
    const n = a.items?.filter((it) => it.key !== "other").length ?? 0;
    summary.push({
      label: `Ajuste de ${a.monthLabel}`,
      detail: n ? `${n} ${n === 1 ? "cobrança paga" : "cobranças pagas"} depois do repasse` : null,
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

  const fixed = header.contract.fixedPayout ?? 0;
  const monthName = s.monthLabel.split(" de ")[0];
  const notes = [
    // FIXED: the sum that lets anyone check a row.
    s.mode === "FIXED" && fixed > 0 && s.vehicles.some((v) => v.cash)
      ? `Teto = dias alugados × ${money(cents(fixed / s.daysInMonth))} (${money(fixed)} ÷ ${s.daysInMonth} dias de ${monthName}). O repasse é o aluguel recebido até o dia do repasse, limitado ao teto${header.contract.adminFeePercent ? `, menos ${header.contract.adminFeePercent.toLocaleString("pt-BR")}% da empresa` : ""}; o que faltar entra quando o locatário pagar.`
      : s.mode === "FIXED" && fixed > 0
        ? `Repasse de cada cobrança = dias pagos × ${money(cents(fixed / s.daysInMonth))} (${money(fixed)} ÷ ${s.daysInMonth} dias de ${monthName})${header.contract.adminFeePercent ? `, menos ${header.contract.adminFeePercent.toLocaleString("pt-BR")}% da empresa` : ""}.`
        : s.rule,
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
    headline: headlineOf(month, s, forecast),
    closingLabel: month.closedAt ? `Fechado em ${br(month.closedAt)}` : month.status === "RUNNING" ? null : "Em aberto",
    draft: s.draft,
    vehicles,
    adjustments: s.adjustments.map((a) => adjustmentBlock(a, audience)),
    summary,
    payments,
    maintenances,
    notes,
    issuedAt: header.issuedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
  };
}
