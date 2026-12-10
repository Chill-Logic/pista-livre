import { calendarPartsInBrasilia } from "@/core/shared/date";
import { similarity } from "@/core/shared/fuzzy";

/**
 * Bank reconciliation as SUGGESTIONS (decision of the owner, 2026-11-13): a
 * pix that fell in our Inter account is matched to what it most likely pays —
 * the open charge of the same value, or the "pix recebido" of a daily rental —
 * and a person confirms. Nothing is settled here. A pair the person dismissed
 * ("não é este") never comes back; a line they ignored ("ignorar este pix")
 * neither. A line already reconciled — a receipt or a settlement that RECORDS
 * that bank line (`bankKey`) — disappears by itself. Pure: no database, no
 * clock.
 */

/** A credit of the bank statement (only incoming money is reconciled). */
export interface BankCredit {
  /** Stable key of the line in the bank (the same the statement notes use). */
  key: string;
  /** The old composite key of the same line (dismissals saved before Dec/2026). */
  legacyKey: string | null;
  date: string; // YYYY-MM-DD
  amount: number;
  /** Who paid, as the bank says (the Inter masks the CPF, the name comes). */
  payerName: string;
}

export interface ReconCustomer {
  id: string;
  name: string;
}

export interface ReconRental {
  id: string;
  code: string;
  customerId: string;
  ratePeriod: string;
  /** In progress (active or being contracted): only these take a pix. */
  live: boolean;
  plate: string | null;
}

export interface ReconOpenCharge {
  id: string;
  customerId: string;
  rentalId: string | null;
  rentalCode: string | null;
  amount: number;
  dueDate: string | null; // YYYY-MM-DD
  label: string;
  /** Asaas charges become "received in cash" there when settled. */
  channel: "asaas" | "manual";
}

/**
 * Money recorded WITHOUT a link to a bank line (a receipt typed by hand, a
 * settlement from before Dec/2026). Only the legacy fallback reads these — see
 * `legacyAlreadyRecorded`.
 */
export interface ReconRecorded {
  customerId: string;
  date: string; // YYYY-MM-DD
  amount: number;
}

export type ReconTarget =
  | {
      kind: "receipt";
      /** `receipt:<rentalId>` — what a dismissal points at. */
      key: string;
      rentalId: string;
      rentalCode: string;
      plate: string | null;
    }
  | {
      kind: "settle";
      key: string; // `settle:<paymentId>`
      paymentId: string;
      rentalId: string | null;
      rentalCode: string | null;
      chargeAmount: number;
      dueDate: string | null;
      label: string;
      channel: "asaas" | "manual";
      /** The pix is exactly the charge's value. */
      exact: boolean;
    };

export interface ReconSuggestion {
  credit: BankCredit;
  customer: ReconCustomer;
  /** Best first; the screen shows the first, "não é este" moves to the next. */
  targets: ReconTarget[];
  confidence: "high" | "medium";
}

export interface ReconInput {
  credits: BankCredit[];
  customers: ReconCustomer[];
  rentals: ReconRental[];
  openCharges: ReconOpenCharge[];
  /** Records with no bank line (legacy fallback only). */
  recorded: ReconRecorded[];
  /** Bank keys already tied to a receipt/settlement: those lines are done. */
  linked: Set<string>;
  /** `${bankKey}|${targetKey}` pairs dismissed, and `${bankKey}|line` for ignored lines. */
  dismissed: Set<string>;
}

/** The payer must be (nearly) the customer: both ways, typos forgiven. */
export const NAME_MATCH_MIN = 0.85;
const CENT = 0.005;

export const dismissKey = (bankKey: string, targetKey: string) => `${bankKey}|${targetKey}`;
export const LINE_TARGET = "line";

export function nameScore(payer: string, customer: string): number {
  return Math.max(similarity(payer, customer), similarity(customer, payer));
}

const sameMoney = (a: number, b: number) => Math.abs(a - b) < CENT;

/** Dismissed under the line's key or under its old composite key (saved before Dec/2026). */
const isDismissed = (dismissed: Set<string>, credit: BankCredit, targetKey: string) =>
  dismissed.has(dismissKey(credit.key, targetKey)) ||
  (credit.legacyKey !== null && dismissed.has(dismissKey(credit.legacyKey, targetKey)));

/**
 * The calendar day of a payment/receipt date, as the operation sees it.
 * Calendar dates are stored at midnight UTC (a typed "paid on" day, the
 * Asaas `paymentDate`): their UTC day IS the day. Anything else is an instant
 * (a settlement stamped `new Date()`, a card payment) and its day is the one
 * in Brasília — read in UTC, a payment at 22h would land on the next day and
 * miss the pix of that night.
 */
export function paymentDay(date: Date): string {
  const iso = date.toISOString();
  if (iso.endsWith("T00:00:00.000Z")) return iso.slice(0, 10);
  const { year, month, day } = calendarPartsInBrasilia(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * LEGACY FALLBACK — only for lines with no bank link. Before Dec/2026 a
 * reconciliation did not record which bank line it used, so "already done"
 * was guessed: a receipt/settlement of the same customer, day and value
 * (each one used once — two pix of R$ 100 and one receipt = one still open).
 * Linked records never get here (`recorded` only has the unlinked ones), so
 * this guess shrinks to old records and to receipts typed by hand. Do not
 * extend it: the link (`bankKey`) is the rule.
 */
function legacyAlreadyRecorded(
  recorded: ReconRecorded[],
  used: Set<number>,
  customerId: string,
  credit: BankCredit,
): boolean {
  const at = recorded.findIndex(
    (r, i) =>
      !used.has(i) && r.customerId === customerId && r.date === credit.date && sameMoney(r.amount, credit.amount),
  );
  if (at < 0) return false;
  used.add(at);
  return true;
}

/** Customers whose name matches the payer; ties within a hair all come (homonyms). */
function matchCustomers(payer: string, customers: ReconCustomer[]): ReconCustomer[] {
  const scored = customers
    .map((c) => ({ c, s: nameScore(payer, c.name) }))
    .filter((x) => x.s >= NAME_MATCH_MIN)
    .sort((a, b) => b.s - a.s);
  if (scored.length === 0) return [];
  const best = scored[0].s;
  return scored.filter((x) => best - x.s < 0.02).map((x) => x.c);
}

export function suggestReconciliations(input: ReconInput): ReconSuggestion[] {
  const out: ReconSuggestion[] = [];
  const used = new Set<number>();
  for (const credit of input.credits) {
    if (credit.amount <= 0 || !credit.payerName.trim()) continue;
    // Already reconciled: a receipt/settlement records this very line.
    if (input.linked.has(credit.key) || (credit.legacyKey !== null && input.linked.has(credit.legacyKey))) continue;
    if (isDismissed(input.dismissed, credit, LINE_TARGET)) continue;

    for (const customer of matchCustomers(credit.payerName, input.customers)) {
      if (legacyAlreadyRecorded(input.recorded, used, customer.id, credit)) continue;

      const charges = input.openCharges
        .filter((c) => c.customerId === customer.id)
        .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
      const exact = charges.filter((c) => sameMoney(c.amount, credit.amount));
      const daily = input.rentals.filter((r) => r.customerId === customer.id && r.live && r.ratePeriod === "DAILY");

      const targets: ReconTarget[] = [];
      const settle = (c: ReconOpenCharge, isExact: boolean): ReconTarget => ({
        kind: "settle",
        key: `settle:${c.id}`,
        paymentId: c.id,
        rentalId: c.rentalId,
        rentalCode: c.rentalCode,
        chargeAmount: c.amount,
        dueDate: c.dueDate,
        label: c.label,
        channel: c.channel,
        exact: isExact,
      });
      // A daily rental takes any pix (it pays the oldest days first); its
      // charges are settled by the receipts, so the receipt is the right door.
      for (const r of daily) {
        targets.push({ kind: "receipt", key: `receipt:${r.id}`, rentalId: r.id, rentalCode: r.code, plate: r.plate });
      }
      const dailyIds = new Set(daily.map((r) => r.id));
      for (const c of exact) if (!c.rentalId || !dailyIds.has(c.rentalId)) targets.push(settle(c, true));
      // No charge of that value: the oldest open one (the pix may be partial or carry a fine).
      if (targets.length === 0) {
        const oldest = charges.find((c) => !c.rentalId || !dailyIds.has(c.rentalId));
        if (oldest) targets.push(settle(oldest, false));
      }

      const open = targets.filter((t) => !isDismissed(input.dismissed, credit, t.key));
      if (open.length === 0) continue;
      const first = open[0];
      const confidence = first.kind === "receipt" || first.exact ? "high" : "medium";
      out.push({ credit, customer, targets: open, confidence });
    }
  }
  // Most recent pix first, as on the statement.
  return out.sort((a, b) => b.credit.date.localeCompare(a.credit.date));
}
