import type { MaintenancePayer } from "../analytics/maintenance-analysis";
import type { StatementDayState } from "../rentals/rent-statement";
import type { PartnerContract, PartnerCost } from "./partner.entity";

/**
 * The partner's payout for ONE calendar month of a contract ("Calcular
 * repasse", 30/11/2026, asked by the owner on the Italo contract): the
 * contract's terms applied to what really happened — the vehicles in the
 * contract, their rentals' paid days and the maintenance the company paid.
 *
 * The rule (contract text, clause 3.1 of the Italo contract):
 * - the payout is measured by CALENDAR month, all vehicles together;
 * - FIXED (cash rule, owner, 10/12/2026: "o que não pode acontecer é a gente
 *   ter o valor referente ao repasse e o parceiro ser lesado por uma conta
 *   esquisita nossa"): the month's CAP is `fixedPayout` ÷ the days of the
 *   month × the days rented (28–31 days rented = the fixed amount); the
 *   payout is the rent RECEIVED for the vehicle between one payout day and
 *   the next (06/12 to 05/01 for December), up to the cap plus what earlier
 *   months still miss; what is missing waits for the money; what passes it
 *   stays with the company. The company's fee (adminFeePercent) comes off it,
 *   then the owner's part of the month's maintenance (COST_SHARE: X% of the
 *   cost; COST_PLUS_FEE: the cost + X%);
 * - SHARE: the rent RECEIVED in the month (cash, no discounts, no late
 *   surcharge, no caution) — investment: the partner's % of it (REVENUE) or of
 *   it minus the maintenance (PROFIT); management: what's left after the
 *   company's fee (% and/or fixed per vehicle, pro rata of the days in contract);
 * - a day paid LATE counts in the month the money arrived; a day paid in
 *   advance counts in its own month (attributed month = the later of the two);
 * - a day covered only by a discount was not received: it doesn't count;
 * - deductions bigger than the payout pay 0 and carry to the next month (the
 *   chain runs from the contract's first month).
 * Pure and tested; the source (infra) loads the facts.
 */

export interface PayoutDay {
  /** Calendar day (midnight UTC). */
  date: Date;
  state: StatementDayState;
  /** PAID: the day of the payment that finished paying it. */
  paidOn: Date | null;
  /** PAID: only discounts paid it (nothing was received). */
  discountOnly: boolean;
  /** Due day of the day's cycle (the charge that pays it); null on a daily rental (one line, not one per day). */
  due?: Date | null;
  /** A day still to come this month (forecast only; the rental's rules, not the real statement). */
  projected?: boolean;
  /** Start of the day's cycle: which charge it belongs to (see `PayoutRental.cycles`). */
  cycleStart?: Date;
}

/**
 * A charge of the rental (its cycle: the day, the week, the month) as the
 * customer sees it: period, due day, rent (no fine nor interest) and what was
 * paid. The statement is told charge by charge (owner, 10/12/2026: "não
 * entendi nada desse extrato"), the money still counted day by day.
 */
export interface PayoutCycle {
  start: Date;
  end: Date;
  due: Date;
  daily: boolean;
  /** Rent of the charge (no fine nor interest). */
  amount: number;
  /** Rent paid (no fine nor interest). */
  paid: number;
  state: "PAID" | "PARTIAL" | "OPEN" | "WAIVED" | "UPCOMING";
  /** Last payment that went into it. */
  paidAt: Date | null;
}

/** One charge in a month's statement and what it gives the partner THIS month. */
export interface PayoutChargeLine extends PayoutCycle {
  /** Billable days of the charge. */
  days: number;
  /** Days counted this month (paid) and their value (FIXED, before the fee). */
  countedDays: number;
  value: number;
  /** Days expected this month (not due yet) and their value. */
  forecastDays: number;
  forecastValue: number;
  /** Days of this month that go to a later month's payout (paid or due then). */
  laterDays: number;
  laterMonth: Date | null;
  /** Days of this month overdue (enter when paid). */
  overdueDays: number;
  /** Days of this charge counted in an EARLIER month's payout. */
  earlierDays: number;
}

export interface PayoutRental {
  id: string;
  code: string;
  customerName: string;
  vehicleId: string;
  /** The rental's days as the rent statement sees them (oldest-first allocation). */
  days: PayoutDay[];
  /** Rent received (cash), without discounts nor late surcharges. */
  receipts: { paidAt: Date; amount: number }[];
  /** The rental's charges, oldest first (absent on old data: the statement falls back to day runs). */
  cycles?: PayoutCycle[];
}

export interface PayoutVehicle {
  vehicleId: string;
  label: string;
  plate: string;
  /** In the contract from/until (YYYY-MM-DD, both included). */
  joinedAt: string;
  leftAt: string | null;
}

export interface PayoutMaintenance {
  id: string;
  vehicleId: string;
  performedAt: Date;
  cost: number | null;
  payer: MaintenancePayer;
  description: string | null;
}

export type PayoutTerms = Pick<
  PartnerContract,
  | "type"
  | "status"
  | "payoutMode"
  | "fixedPayout"
  | "adminFeePercent"
  | "adminFeeFixed"
  | "shareBase"
  | "sharePercent"
  | "maintenanceFeePercent"
  | "maintenanceMode"
  | "costs"
  | "startDate"
  | "endDate"
>;

export interface PayoutInput {
  terms: PayoutTerms;
  vehicles: PayoutVehicle[];
  rentals: PayoutRental[];
  maintenances: PayoutMaintenance[];
  year: number;
  /** 1–12. */
  month: number;
  /** Today in Brasília (calendar day, midnight UTC). */
  today: Date;
  /** Day of the next month the payout is due (monthly); 5 when not set. */
  payoutDay?: number | null;
}

/**
 * What a run of days was, for the statement ("pagos de 14/11 a 27/11"):
 * PAID = of the month, counted now; LATE = of an earlier month, paid this
 * month (counted now); PAID_LATER = of the month, paid in a later month
 * (counted there); UNPAID (its charge is overdue); WAIVED (waived or a day
 * that doesn't charge); DISCOUNT (paid only by a discount).
 * Forecast (not due yet, never in the payout until paid): FORECAST = of the
 * month, expected this month; FORECAST_LATE = of an earlier month, expected
 * this month; FORECAST_LATER = of the month, expected in a later month (its
 * charge is due then). UPCOMING = the old name, kept for frozen snapshots.
 */
export type PayoutPeriodKind =
  | "PAID"
  | "LATE"
  | "PAID_LATER"
  | "UNPAID"
  | "UPCOMING"
  | "FORECAST"
  | "FORECAST_LATE"
  | "FORECAST_LATER"
  | "WAIVED"
  | "DISCOUNT";

export interface PayoutPeriod {
  kind: PayoutPeriodKind;
  /** Calendar days, both included. */
  from: Date;
  through: Date;
  days: number;
  /**
   * FORECAST* / UNPAID: the due day of the charge that pays these days (one
   * period per charge); PAID_LATER: the 1st of the month it was paid in.
   */
  ref?: Date | null;
}

export interface PayoutRentalLine {
  rentalId: string;
  code: string;
  customerName: string;
  /** Days of the month this rental had the vehicle (paid or not), in the contract. */
  rentedDays: number;
  /** Days of the month paid and counted this month. */
  paidDays: number;
  /** Days of EARLIER months paid this month (late), counted now. */
  latePaidDays: number;
  /** Days of the month paid only next month(s): they count there. */
  paidLaterDays: number;
  /** Days of the month still unpaid (open or partly paid). */
  unpaidDays: number;
  /** Days waived or that don't charge (e.g. Sunday on a daily rental). */
  waivedDays: number;
  /** Days of the month paid only by a discount. */
  discountDays: number;
  /** Days of the current cycle not due yet. */
  upcomingDays: number;
  /** Rent received in the month (cash). */
  received: number;
  /** FIXED: what the counted days are worth (before the fee). */
  value: number;
  /** FIXED: of `value`, what the days of EARLIER months (paid late, now) are worth. */
  lateValue: number;
  /** Days not due yet whose charge falls in this month (forecast, not in `value`). */
  forecastDays: number;
  /** FIXED: what they will be worth when paid (before the fee). */
  forecastValue: number;
  /** The days above as runs of consecutive days, oldest first. */
  periods: PayoutPeriod[];
  /** The charges that matter this month, oldest first (absent on old snapshots). */
  charges?: PayoutChargeLine[];
}

export interface PayoutMaintenanceLine {
  id: string;
  performedAt: Date;
  cost: number | null;
  payer: MaintenancePayer;
  description: string | null;
  /** Counted in the owner's part (paid by the company, with a cost). */
  counted: boolean;
}

/**
 * FIXED, cash rule: how the vehicle's payout came out — the cap, what came in
 * between the payout days, what earlier months still missed.
 */
export interface PayoutCash {
  /** The window of the rent that pays this month: after the previous payout day through this one. */
  from: Date;
  through: Date;
  /** The month's cap (before the fee) and the rented days behind it. */
  cap: number;
  capDays: number;
  /** What earlier months still miss (their cap not covered by rent yet). */
  pendingIn: number;
  /** Rent received in the window. */
  cash: number;
  /** Rent still expected in the window (charges not due yet). */
  cashForecast: number;
  /** Cap + pending not covered: waits for the money (next payouts). */
  shortfall: number;
}

export interface PayoutVehicleLine {
  vehicleId: string;
  label: string;
  plate: string;
  /** Days of the month the vehicle was in the contract. */
  contractDays: number;
  paidDays: number;
  latePaidDays: number;
  unpaidDays: number;
  /** Rent received in the month for this vehicle (cash). */
  received: number;
  /** FIXED: value of the counted days; SHARE: the partner's share before costs. */
  gross: number;
  /** The company's fee (FIXED: % of the gross; MANAGEMENT SHARE: % + fixed). */
  fee: number;
  /** Maintenance the company paid in the month (with a cost). */
  maintenanceCost: number;
  /** What of it comes off the partner's payout. */
  maintenanceShare: number;
  /** gross − fee − maintenanceShare. */
  net: number;
  /** FIXED: what the forecast days add when paid (after the fee); never in `net`. */
  forecast: number;
  /** FIXED (statements from 10/12/2026 on): the cash rule's numbers. */
  cash?: PayoutCash;
  rentals: PayoutRentalLine[];
  maintenances: PayoutMaintenanceLine[];
}

export interface PartnerPayoutStatement {
  year: number;
  month: number;
  /** "novembro de 2026". */
  monthLabel: string;
  from: Date;
  through: Date;
  daysInMonth: number;
  /** The month is still running: the numbers grow until it ends. */
  partial: boolean;
  /** The contract is a draft: a simulation over real data. */
  draft: boolean;
  mode: PayoutTerms["payoutMode"];
  type: PayoutTerms["type"];
  vehicles: PayoutVehicleLine[];
  totals: {
    paidDays: number;
    latePaidDays: number;
    unpaidDays: number;
    received: number;
    gross: number;
    fee: number;
    maintenanceCost: number;
    maintenanceShare: number;
    /** Sum of the vehicles' net (before the carried balance). */
    subtotal: number;
    /** Balance carried from earlier months (deductions above the payout). */
    carryIn: number;
    /** Sum of `adjustments` (closed months that changed after closing; + or −). */
    adjustment: number;
    /** What the partner receives for the month (never below 0). */
    payout: number;
    /** Carried to the next month. */
    carryOut: number;
    /** Forecast still to be paid this month (FIXED), outside `payout`. */
    forecast: number;
  };
  /**
   * Closed (already paid) months whose numbers changed after closing — e.g. a
   * settlement corrected later. The closed month never changes; the difference
   * comes here, in the first open month.
   */
  adjustments: PayoutAdjustment[];
  /** The rule in plain words (for the screen and the summary). */
  rule: string;
  warnings: string[];
}

export interface PayoutAdjustment {
  year: number;
  month: number;
  /** "novembro de 2026". */
  monthLabel: string;
  /** + = the partner has more to receive; − = less. */
  amount: number;
  /**
   * What makes it up, charge by charge, so nobody has to do the math (owner,
   * 10/12/2026: "só ler, pagar, dar baixa"). Absent on old snapshots.
   */
  items?: PayoutAdjustmentItem[];
}

/** One charge of a closed month that changed after the payout (paid later, usually). */
export interface PayoutAdjustmentItem {
  /** rentalId|YYYY-MM-DD of the charge's start; "other" for the rest. */
  key: string;
  vehicle: string | null;
  code: string | null;
  customerName: string | null;
  start: Date | null;
  end: Date | null;
  paidAt: Date | null;
  /** Days of the closed month that entered (− = left). */
  days: number;
  amount: number;
}

const DAY_MS = 86_400_000;
const MONTHS = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const COST_LABELS: Record<PartnerCost, string> = {
  maintenance: "manutenção",
  insurance: "seguro",
  tracker: "rastreador",
  taxes: "IPVA e licenciamento",
  fines: "multas",
};

const cents = (n: number) => Math.round(n * 100) / 100;
const monthIndex = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();
const daysInMonthOf = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
const isoDay = (s: string) => new Date(`${s}T00:00:00Z`);
const money = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const monthLabelOf = (year: number, month: number) => `${MONTHS[month - 1]} de ${year}`;

/** Consecutive days of the same kind become one period. */
function toPeriods(days: { date: Date; kind: PayoutPeriodKind; ref?: Date | null }[]): PayoutPeriod[] {
  const sorted = [...days].sort((a, b) => a.date.getTime() - b.date.getTime());
  const out: PayoutPeriod[] = [];
  for (const d of sorted) {
    const last = out.at(-1);
    const sameRef = (last?.ref?.getTime() ?? null) === (d.ref?.getTime() ?? null);
    // A daily rental's forecast is one line through the days that don't
    // charge (e.g. Sundays), which leave no tag between them.
    const dailyForecast = d.kind.startsWith("FORECAST") && !d.ref;
    const next = d.date.getTime() - (last?.through.getTime() ?? 0) === DAY_MS;
    if (last && last.kind === d.kind && sameRef && (next || dailyForecast)) {
      last.through = d.date;
      last.days += 1;
    } else {
      out.push({ kind: d.kind, from: d.date, through: d.date, days: 1, ...(d.ref ? { ref: d.ref } : {}) });
    }
  }
  return out;
}

/** Company-paid maintenance (its cost reaches the partner's part). */
const companyPaid = (p: MaintenancePayer) => p === "COMPANY" || p === "CUSTOMER_REIMBURSED";

export interface MonthResult {
  vehicles: PayoutVehicleLine[];
  subtotal: number;
}

/** The first month the contract measures (its start). */
export function firstMonthIndex(terms: PayoutTerms): number {
  return monthIndex(isoDay(terms.startDate));
}

/** The vehicle's days in the contract (from/until, both included; null = open). */
function vehicleSpan(terms: PayoutTerms, v: PayoutVehicle): { from: Date; to: Date | null } {
  const contractFrom = isoDay(terms.startDate);
  const vFrom = isoDay(v.joinedAt) > contractFrom ? isoDay(v.joinedAt) : contractFrom;
  const ends = [v.leftAt, terms.endDate].filter((d): d is string => d != null).map(isoDay);
  return { from: vFrom, to: ends.sort((a, b) => a.getTime() - b.getTime())[0] ?? null };
}

/** The payout day of month `idx` (in the next month; 5 when not set, clamped to its length). */
function payoutDueOf(idx: number, payoutDay: number | null | undefined): Date {
  const year = Math.floor(idx / 12);
  const monthZero = idx % 12;
  const nextMonthDays = new Date(Date.UTC(year, monthZero + 2, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthZero + 1, Math.min(payoutDay ?? 5, nextMonthDays)));
}

/** The vehicle's cap in month `idx`: each rented day (not waived, not paid only by a discount) × fixed ÷ days of the month. */
function capOf(input: Omit<PayoutInput, "year" | "month">, v: PayoutVehicle, idx: number): { cap: number; days: number } {
  const span = vehicleSpan(input.terms, v);
  const fixed = Math.max(0, input.terms.fixedPayout ?? 0);
  const seen = new Set<number>();
  for (const r of input.rentals) {
    if (r.vehicleId !== v.vehicleId) continue;
    for (const d of r.days) {
      if (monthIndex(d.date) !== idx || d.date < span.from || (span.to && d.date > span.to)) continue;
      if (d.state === "WAIVED" || d.state === "OFF" || (d.state === "PAID" && d.discountOnly)) continue;
      seen.add(d.date.getTime());
    }
  }
  const year = Math.floor(idx / 12);
  const daysInMonth = new Date(Date.UTC(year, (idx % 12) + 1, 0)).getUTCDate();
  return { cap: (fixed / daysInMonth) * seen.size, days: seen.size };
}

/** Rent received for the vehicle from `from` through `through` (paid while in the contract or after it). */
function cashOf(input: Omit<PayoutInput, "year" | "month">, v: PayoutVehicle, from: Date, through: Date): number {
  const span = vehicleSpan(input.terms, v);
  let sum = 0;
  for (const r of input.rentals) {
    if (r.vehicleId !== v.vehicleId) continue;
    for (const p of r.receipts) if (p.paidAt >= from && p.paidAt <= through && p.paidAt >= span.from) sum += p.amount;
  }
  return sum;
}

/** The window of the rent that pays month `idx`: the day after the previous payout day through this one (the first month: from the start). */
function cashWindow(input: Omit<PayoutInput, "year" | "month">, v: PayoutVehicle, idx: number): { from: Date; through: Date } {
  const span = vehicleSpan(input.terms, v);
  const first = firstMonthIndex(input.terms);
  const through = payoutDueOf(idx, input.payoutDay);
  const from = idx <= first ? span.from : new Date(payoutDueOf(idx - 1, input.payoutDay).getTime() + DAY_MS);
  return { from: from < span.from ? span.from : from, through };
}

/**
 * The cash rule for one vehicle in month `idx`: the chain from the contract's
 * first month gives what earlier months still miss.
 */
function cashRule(input: Omit<PayoutInput, "year" | "month">, v: PayoutVehicle, idx: number): Omit<PayoutCash, "cashForecast"> & { gross: number } {
  let pending = 0;
  for (let m = firstMonthIndex(input.terms); m < idx; m++) {
    const w = cashWindow(input, v, m);
    const due = capOf(input, v, m).cap + pending;
    pending = Math.max(0, due - Math.min(cashOf(input, v, w.from, w.through), due));
  }
  const w = cashWindow(input, v, idx);
  const { cap, days } = capOf(input, v, idx);
  const cash = cashOf(input, v, w.from, w.through);
  const gross = Math.min(cash, cap + pending);
  return { from: w.from, through: w.through, cap, capDays: days, pendingIn: pending, cash, shortfall: Math.max(0, cap + pending - gross), gross };
}

/**
 * One month of the contract, before the carried balance. `idx` is
 * year × 12 + month (0-based) — the chain runs month by month.
 */
export function computeMonth(input: Omit<PayoutInput, "year" | "month">, idx: number): MonthResult {
  const { terms } = input;
  const year = Math.floor(idx / 12);
  const monthZero = idx % 12;
  const from = new Date(Date.UTC(year, monthZero, 1));
  const through = new Date(Date.UTC(year, monthZero + 1, 0));
  const daysInMonth = through.getUTCDate();
  const contractFrom = isoDay(terms.startDate);
  const contractTo = terms.endDate ? isoDay(terms.endDate) : null;
  const fixed = Math.max(0, terms.fixedPayout ?? 0);
  const feePct = Math.max(0, terms.adminFeePercent ?? 0) / 100;
  const maintPct = Math.max(0, terms.maintenanceFeePercent ?? 0) / 100;
  const sharePct = Math.max(0, terms.sharePercent ?? 0) / 100;
  // When the month's payout is due (the contract's day of the next month; 5 when not set).
  const nextMonthDays = new Date(Date.UTC(year, monthZero + 2, 0)).getUTCDate();
  const payoutDue = new Date(Date.UTC(year, monthZero + 1, Math.min(input.payoutDay ?? 5, nextMonthDays)));

  const vehicles: PayoutVehicleLine[] = [];
  for (const v of input.vehicles) {
    const vFrom = isoDay(v.joinedAt) > contractFrom ? isoDay(v.joinedAt) : contractFrom;
    const leftAt = v.leftAt ? isoDay(v.leftAt) : null;
    const vTo = [leftAt, contractTo].filter((d): d is Date => d != null).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    const inContract = (d: Date) => d >= vFrom && (vTo == null || d <= vTo);
    const start = vFrom > from ? vFrom : from;
    const end = vTo && vTo < through ? vTo : through;
    const contractDays = end >= start ? Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1 : 0;
    const cashR = terms.payoutMode === "FIXED" ? cashRule(input, v, idx) : null;
    let cashForecast = 0;

    const rentals: PayoutRentalLine[] = [];
    for (const r of input.rentals.filter((x) => x.vehicleId === v.vehicleId)) {
      const line: PayoutRentalLine = {
        rentalId: r.id,
        code: r.code,
        customerName: r.customerName,
        rentedDays: 0,
        paidDays: 0,
        latePaidDays: 0,
        paidLaterDays: 0,
        unpaidDays: 0,
        waivedDays: 0,
        discountDays: 0,
        upcomingDays: 0,
        received: 0,
        value: 0,
        lateValue: 0,
        forecastDays: 0,
        forecastValue: 0,
        periods: [],
      };
      const tagged: { date: Date; kind: PayoutPeriodKind; ref?: Date | null }[] = [];
      // Per charge (cycle): what each one gives the partner this month.
      const perCharge = new Map<number, Omit<PayoutChargeLine, keyof PayoutCycle>>();
      const charge = (d: PayoutDay) => {
        const key = d.cycleStart?.getTime();
        if (key == null) return null;
        let c = perCharge.get(key);
        if (!c) {
          c = { days: 0, countedDays: 0, value: 0, forecastDays: 0, forecastValue: 0, laterDays: 0, laterMonth: null, overdueDays: 0, earlierDays: 0 };
          perCharge.set(key, c);
        }
        return c;
      };
      for (const d of r.days) {
        if (!inContract(d.date)) continue;
        const own = monthIndex(d.date);
        const c = d.state === "WAIVED" || d.state === "OFF" ? null : charge(d);
        if (c) c.days += 1;
        const dayValue = fixed / daysInMonthOf(d.date);
        // Competence (owner, 10/12/2026): a day counts in ITS month, once
        // paid. Paid after the month's payout was registered, it comes as an
        // "Ajuste de <mês>" in the next one (partner-account.ts).
        if (own !== idx) {
          if (c && own < idx) c.earlierDays += 1;
          continue;
        }
        if (d.state === "PAID" && !d.discountOnly) {
          if (c) {
            c.countedDays += 1;
            c.value += dayValue;
          }
          line.paidDays += 1;
          line.value += dayValue;
          tagged.push({ date: d.date, kind: "PAID" });
        }
        if (d.state === "UPCOMING") {
          // Not due yet: expected in this payout when its charge is due by the
          // payout's due day; due later, it comes as an adjustment.
          if (!d.due || d.due <= payoutDue) {
            if (c) {
              c.forecastDays += 1;
              c.forecastValue += dayValue;
            }
            line.forecastDays += 1;
            line.forecastValue += dayValue;
            tagged.push({ date: d.date, kind: "FORECAST", ref: d.due ?? null });
          } else {
            if (c) {
              c.laterDays += 1;
              c.laterMonth = new Date(Date.UTC(year, monthZero + 1, 1));
            }
            tagged.push({ date: d.date, kind: "FORECAST_LATER", ref: d.due });
          }
        }
        if (own !== idx) continue;
        if (!d.projected) line.rentedDays += 1;
        if (d.state === "PAID" && d.discountOnly) {
          line.discountDays += 1;
          tagged.push({ date: d.date, kind: "DISCOUNT" });
        } else if (d.state === "OPEN" || d.state === "PARTIAL") {
          if (c) c.overdueDays += 1;
          line.unpaidDays += 1;
          tagged.push({ date: d.date, kind: "UNPAID", ref: d.due ?? null });
        } else if (d.state === "WAIVED" || d.state === "OFF") {
          line.waivedDays += 1;
          tagged.push({ date: d.date, kind: "WAIVED" });
        } else if (d.state === "UPCOMING" && !d.projected) {
          line.upcomingDays += 1;
        }
      }
      line.periods = toPeriods(tagged);
      if (r.cycles && cashR) {
        // Cash rule: the charges that matter for this payout — paid in the
        // window, due in it, or still overdue from before.
        const inWindow = (d: Date | null) => d != null && d >= cashR.from && d <= cashR.through;
        line.charges = r.cycles.flatMap((cy) => {
          const paidIn = cy.paid > 0 && inWindow(cy.paidAt);
          const unpaid = cy.state !== "PAID" && cy.state !== "WAIVED";
          const dueIn = unpaid && inWindow(cy.due);
          const overdue = (cy.state === "OPEN" || cy.state === "PARTIAL") && cy.due < cashR.from;
          if (!paidIn && !dueIn && !overdue) return [];
          const expected = dueIn && cy.due >= input.today && (cy.state === "UPCOMING" || cy.state === "PARTIAL") ? Math.max(0, cy.amount - cy.paid) : 0;
          cashForecast += expected;
          return [{
            ...cy,
            days: 0,
            countedDays: 0,
            value: paidIn ? cy.paid : 0,
            forecastDays: 0,
            forecastValue: expected,
            laterDays: 0,
            laterMonth: null,
            overdueDays: 0,
            earlierDays: 0,
          }];
        });
      } else if (r.cycles) {
        line.charges = r.cycles.flatMap((cy) => {
          const c = perCharge.get(cy.start.getTime());
          if (!c || c.countedDays + c.forecastDays + c.laterDays + c.overdueDays === 0) return [];
          // Unrounded: a run of daily charges is summed before rounding.
          return [{ ...cy, ...c }];
        });
      }
      line.received = r.receipts
        .filter((p) => monthIndex(p.paidAt) === idx && inContract(p.paidAt))
        .reduce((s, p) => s + p.amount, 0);
      if (line.rentedDays + line.latePaidDays + line.forecastDays + line.received > 0 || line.periods.length > 0 || (cashR && line.charges?.length)) {
        rentals.push({
          ...line,
          received: cents(line.received),
          value: cents(line.value),
          lateValue: cents(line.lateValue),
          forecastValue: cents(line.forecastValue),
        });
      }
    }

    const maintenances: PayoutMaintenanceLine[] = input.maintenances
      .filter((m) => m.vehicleId === v.vehicleId && monthIndex(m.performedAt) === idx && inContract(m.performedAt))
      .sort((a, b) => a.performedAt.getTime() - b.performedAt.getTime())
      .map((m) => ({
        id: m.id,
        performedAt: m.performedAt,
        cost: m.cost,
        payer: m.payer,
        description: m.description,
        counted: companyPaid(m.payer) && (m.cost ?? 0) > 0,
      }));
    const maintenanceCost = maintenances.filter((m) => m.counted).reduce((s, m) => s + (m.cost ?? 0), 0);
    const received = rentals.reduce((s, r) => s + r.received, 0);

    let gross = 0;
    let fee = 0;
    let maintenanceShare = 0;
    if (terms.payoutMode === "FIXED") {
      gross = cashR ? cashR.gross : rentals.reduce((s, r) => s + r.value, 0);
      fee = gross * feePct;
      maintenanceShare =
        terms.maintenanceMode === "COST_PLUS_FEE" ? maintenanceCost * (1 + maintPct) : maintenanceCost * maintPct;
    } else if (terms.type === "INVESTMENT") {
      if (terms.shareBase === "PROFIT") {
        gross = sharePct * (received - maintenanceCost);
      } else {
        gross = sharePct * received;
        maintenanceShare = terms.costs.maintenance === "PARTNER" ? maintenanceCost : 0;
      }
    } else {
      fee = feePct * received + Math.max(0, terms.adminFeeFixed ?? 0) * (contractDays / daysInMonth);
      gross = received;
      maintenanceShare = terms.costs.maintenance === "PARTNER" ? maintenanceCost : 0;
    }
    const net = gross - fee - maintenanceShare;
    const forecast = cashR
      ? (Math.min(cashR.cash + cashForecast, cashR.cap + cashR.pendingIn) - cashR.gross) * (1 - feePct)
      : 0;

    if (contractDays === 0 && rentals.length === 0 && maintenances.length === 0 && !(cashR && cashR.gross + cashR.pendingIn > 0)) continue;
    vehicles.push({
      vehicleId: v.vehicleId,
      label: v.label,
      plate: v.plate,
      contractDays,
      paidDays: rentals.reduce((s, r) => s + r.paidDays, 0),
      latePaidDays: rentals.reduce((s, r) => s + r.latePaidDays, 0),
      unpaidDays: rentals.reduce((s, r) => s + r.unpaidDays, 0),
      received: cents(received),
      gross: cents(gross),
      fee: cents(fee),
      maintenanceCost: cents(maintenanceCost),
      maintenanceShare: cents(maintenanceShare),
      net: cents(net),
      forecast: cents(forecast),
      ...(cashR
        ? {
            cash: {
              from: cashR.from,
              through: cashR.through,
              cap: cents(cashR.cap),
              capDays: cashR.capDays,
              pendingIn: cents(cashR.pendingIn),
              cash: cents(cashR.cash),
              cashForecast: cents(cashForecast),
              shortfall: cents(cashR.shortfall),
            },
          }
        : {}),
      rentals,
      maintenances,
    });
  }
  return { vehicles, subtotal: cents(vehicles.reduce((s, v) => s + v.net, 0)) };
}

function ruleOf(terms: PayoutTerms): string {
  const pct = (n: number | null) => `${(n ?? 0).toLocaleString("pt-BR")}%`;
  if (terms.payoutMode === "FIXED") {
    const fee = terms.adminFeePercent ? `, menos ${pct(terms.adminFeePercent)} da empresa` : "";
    const maint = !terms.maintenanceFeePercent
      ? terms.maintenanceMode === "COST_PLUS_FEE"
        ? " Desconta a manutenção paga pela empresa no mês, pelo custo."
        : ""
      : terms.maintenanceMode === "COST_PLUS_FEE"
        ? ` Desconta a manutenção do mês pelo custo + ${pct(terms.maintenanceFeePercent)}.`
        : ` Desconta ${pct(terms.maintenanceFeePercent)} da manutenção do mês.`;
    return (
      `Teto de ${money(terms.fixedPayout ?? 0)} por veículo no mês, proporcional aos dias alugados${fee}. ` +
      `Repasse = aluguel recebido entre um repasse e outro, até o teto; o que faltar entra quando o locatário pagar.${maint}`
    );
  }
  if (terms.type === "INVESTMENT") {
    return terms.shareBase === "PROFIT"
      ? `O parceiro recebe ${pct(terms.sharePercent)} do aluguel recebido no mês menos a manutenção paga pela empresa.`
      : `O parceiro recebe ${pct(terms.sharePercent)} do aluguel recebido no mês.`;
  }
  const parts = [
    terms.adminFeePercent ? `${pct(terms.adminFeePercent)} do aluguel recebido` : null,
    terms.adminFeeFixed ? `${money(terms.adminFeeFixed)} por veículo no mês (proporcional aos dias no contrato)` : null,
  ].filter(Boolean);
  return `O proprietário recebe o aluguel recebido no mês menos a taxa da empresa${parts.length ? ` (${parts.join(" + ")})` : ""}.`;
}

/** Index of a month: year × 12 + month (0-based). */
export const payoutMonthIndex = (year: number, month: number) => year * 12 + (month - 1);
export const monthOfIndex = (idx: number) => ({ year: Math.floor(idx / 12), month: (idx % 12) + 1 });

/**
 * The statement of one month given what comes in from before it: the balance
 * carried (`carryIn`, deductions above earlier payouts) and the adjustments of
 * closed months. The partner account (partner-account.ts) runs the chain with
 * the closed months frozen; `partnerPayoutStatement` runs it all live.
 */
export function monthStatement(
  input: Omit<PayoutInput, "year" | "month">,
  year: number,
  month: number,
  carry: { carryIn: number; adjustments: PayoutAdjustment[] },
  computed?: MonthResult,
): PartnerPayoutStatement {
  const { terms } = input;
  const idx = payoutMonthIndex(year, month);
  const first = firstMonthIndex(terms);
  const todayIdx = monthIndex(input.today);
  const from = new Date(Date.UTC(year, month - 1, 1));
  const through = new Date(Date.UTC(year, month, 0));
  const warnings: string[] = [];
  const current = idx >= first ? (computed ?? computeMonth(input, idx)) : { vehicles: [], subtotal: 0 };
  const adjustment = cents(carry.adjustments.reduce((s, a) => s + a.amount, 0));
  const due = cents(current.subtotal + adjustment - carry.carryIn);

  if (idx < first) warnings.push(`O contrato começa em ${isoDay(terms.startDate).toLocaleDateString("pt-BR", { timeZone: "UTC" })}: este mês é anterior a ele.`);
  if (idx > todayIdx) warnings.push("Este mês ainda não começou.");
  else if (idx === todayIdx) warnings.push("O mês ainda está correndo: o valor cresce até o último dia.");
  if (terms.status === "DRAFT") warnings.push("O contrato ainda é rascunho: é uma simulação com os dados reais, ainda não vale como repasse.");
  if (input.vehicles.length === 0) warnings.push("O contrato não tem veículos.");
  const manual = (["insurance", "tracker"] as PartnerCost[]).filter((c) => terms.costs[c] === "PARTNER");
  if (manual.length) {
    warnings.push(
      `${manual.map((c) => COST_LABELS[c]).join(" e ")} a cargo do parceiro não entram neste cálculo: desconte à mão, pelo valor pago no mês.`,
    );
  }
  const pending = current.vehicles.flatMap((v) => v.maintenances.filter((m) => m.payer === "CUSTOMER_PENDING"));
  if (pending.length) warnings.push(`${pending.length} manutenção(ões) do mês com reembolso em análise: só entram quando o reembolso for pago.`);
  const noCost = current.vehicles.flatMap((v) => v.maintenances.filter((m) => companyPaid(m.payer) && !(m.cost && m.cost > 0)));
  if (noCost.length) warnings.push(`${noCost.length} manutenção(ões) do mês sem valor informado.`);

  const sum = (f: (v: PayoutVehicleLine) => number) => cents(current.vehicles.reduce((s, v) => s + f(v), 0));
  return {
    year,
    month,
    monthLabel: monthLabelOf(year, month),
    from,
    through,
    daysInMonth: through.getUTCDate(),
    partial: idx === todayIdx,
    draft: terms.status === "DRAFT",
    mode: terms.payoutMode,
    type: terms.type,
    vehicles: current.vehicles,
    totals: {
      paidDays: sum((v) => v.paidDays),
      latePaidDays: sum((v) => v.latePaidDays),
      unpaidDays: sum((v) => v.unpaidDays),
      received: sum((v) => v.received),
      gross: sum((v) => v.gross),
      fee: sum((v) => v.fee),
      maintenanceCost: sum((v) => v.maintenanceCost),
      maintenanceShare: sum((v) => v.maintenanceShare),
      subtotal: current.subtotal,
      carryIn: carry.carryIn,
      adjustment,
      payout: Math.max(0, due),
      carryOut: due < 0 ? cents(-due) : 0,
      forecast: sum((v) => v.forecast ?? 0),
    },
    adjustments: carry.adjustments,
    rule: ruleOf(terms),
    warnings,
  };
}

/**
 * The statement of one month, with the balance carried from the months
 * before it (from the contract's start), everything live (no closed months).
 * Throws nothing: an out-of-range month comes back empty with a warning.
 */
export function partnerPayoutStatement(input: PayoutInput): PartnerPayoutStatement {
  const idx = payoutMonthIndex(input.year, input.month);
  let carryIn = 0;
  for (let m = firstMonthIndex(input.terms); m < idx; m++) {
    const due = computeMonth(input, m).subtotal - carryIn;
    carryIn = due < 0 ? cents(-due) : 0;
  }
  return monthStatement(input, input.year, input.month, { carryIn, adjustments: [] });
}

export const PAYOUT_PERIOD_LABELS: Record<PayoutPeriodKind, string> = {
  PAID: "Pagos",
  LATE: "De meses anteriores, pagos agora",
  PAID_LATER: "Pagos no mês seguinte",
  UNPAID: "Em atraso",
  UPCOMING: "A vencer",
  FORECAST: "Previsto",
  FORECAST_LATE: "Previsto, de mês anterior",
  FORECAST_LATER: "Previsto para o mês seguinte",
  WAIVED: "Abonados ou sem cobrança",
  DISCOUNT: "Pagos só com desconto",
};

const ddmm = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

/** "Pagos: 14/11 a 27/11 (14 dias)" — one day reads "Pagos: 30/11 (1 dia)". */
export function periodText(p: PayoutPeriod): string {
  const span = p.days === 1 ? ddmm(p.from) : `${ddmm(p.from)} a ${ddmm(p.through)}`;
  const due = p.ref && p.kind !== "PAID_LATER" ? `, vence ${ddmm(p.ref)}` : "";
  return `${PAYOUT_PERIOD_LABELS[p.kind]}: ${span} (${p.days} ${p.days === 1 ? "dia" : "dias"}${due})`;
}

/** The statement as plain text (to copy to WhatsApp). */
export function partnerPayoutSummary(s: PartnerPayoutStatement, header: { code: string; partnerName: string }): string {
  const lines: string[] = [];
  lines.push(`Repasse de ${s.monthLabel} — ${header.partnerName} (${header.code})`);
  if (s.partial) lines.push("(parcial: o mês ainda está correndo)");
  if (s.draft) lines.push("(simulação: contrato em rascunho)");
  lines.push("");
  for (const v of s.vehicles) {
    lines.push(`${v.label} · ${v.plate}`);
    for (const r of v.rentals) {
      const parts = [
        `${r.paidDays} dia(s) pago(s)`,
        r.latePaidDays ? `${r.latePaidDays} de meses anteriores pago(s) agora` : null,
        r.unpaidDays ? `${r.unpaidDays} em aberto` : null,
        r.paidLaterDays ? `${r.paidLaterDays} pago(s) depois (entram no mês do pagamento)` : null,
        r.forecastDays ? `${r.forecastDays} previsto(s) no mês` : null,
      ].filter(Boolean);
      lines.push(`  ${r.code} · ${r.customerName}: ${parts.join(", ")}`);
      for (const p of r.periods) lines.push(`    ${periodText(p)}`);
    }
    if (s.mode === "FIXED") {
      if (v.cash) lines.push(`  Teto: ${money(v.cash.cap)}${v.cash.pendingIn ? ` + pendente ${money(v.cash.pendingIn)}` : ""} · recebido de ${ddmm(v.cash.from)} a ${ddmm(v.cash.through)}: ${money(v.cash.cash)}`);
      lines.push(`  ${v.cash ? "Repasse" : "Valor dos dias"}: ${money(v.gross)}${v.fee ? ` · taxa ${money(v.fee)}` : ""}${v.maintenanceShare ? ` · manutenção ${money(v.maintenanceShare)}` : ""} → ${money(v.net)}`);
    } else {
      lines.push(`  Aluguel recebido: ${money(v.received)} · parte do parceiro ${money(v.gross)}${v.fee ? ` · taxa ${money(v.fee)}` : ""}${v.maintenanceShare ? ` · manutenção ${money(v.maintenanceShare)}` : ""} → ${money(v.net)}`);
    }
  }
  if (!s.vehicles.length) lines.push("Nenhum veículo com movimento no mês.");
  lines.push("");
  for (const a of s.adjustments) lines.push(`Ajuste de ${a.monthLabel} (mês já pago, recalculado): ${a.amount > 0 ? "+" : "−"}${money(Math.abs(a.amount))}`);
  if (s.totals.carryIn) lines.push(`Saldo a descontar de meses anteriores: ${money(s.totals.carryIn)}`);
  lines.push(`Total do repasse: ${money(s.totals.payout)}`);
  if (s.totals.carryOut) lines.push(`Fica para o próximo mês: ${money(s.totals.carryOut)}`);
  if (s.totals.forecast) lines.push(`Previsto até o fim do mês: ${money(s.totals.forecast)} (entra quando o locatário pagar)`);
  lines.push("");
  lines.push(s.rule);
  return lines.join("\n");
}
