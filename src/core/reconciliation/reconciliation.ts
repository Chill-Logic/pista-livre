import { similarity } from "@/core/shared/fuzzy";

/**
 * Bank reconciliation as SUGGESTIONS (decision of the owner, 2026-11-13): a
 * pix that fell in our Inter account is matched to what it most likely pays —
 * the open charge of the same value, or the "pix recebido" of a daily rental —
 * and a person confirms. Nothing is settled here. A pair the person dismissed
 * ("não é este") never comes back; a line they ignored ("ignorar este pix")
 * neither. A suggestion already done (receipt or settlement on that day and
 * value) disappears by itself. Pure: no database, no clock.
 */

/** A credit of the bank statement (only incoming money is reconciled). */
export interface BankCredit {
  /** Stable key of the line in the bank (the same the statement notes use). */
  key: string;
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

/** Money already recorded (a receipt, a settled charge): the "done" check. */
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
  recorded: ReconRecorded[];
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
  // Two pix of R$ 100 on the same day and one receipt: one is done, one is not.
  const used = new Set<number>();
  for (const credit of input.credits) {
    if (credit.amount <= 0 || !credit.payerName.trim()) continue;
    if (input.dismissed.has(dismissKey(credit.key, LINE_TARGET))) continue;

    for (const customer of matchCustomers(credit.payerName, input.customers)) {
      const recordedAt = input.recorded.findIndex(
        (r, i) =>
          !used.has(i) && r.customerId === customer.id && r.date === credit.date && sameMoney(r.amount, credit.amount),
      );
      if (recordedAt >= 0) {
        used.add(recordedAt);
        continue;
      }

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

      const open = targets.filter((t) => !input.dismissed.has(dismissKey(credit.key, t.key)));
      if (open.length === 0) continue;
      const first = open[0];
      const confidence = first.kind === "receipt" || first.exact ? "high" : "medium";
      out.push({ credit, customer, targets: open, confidence });
    }
  }
  // Most recent pix first, as on the statement.
  return out.sort((a, b) => b.credit.date.localeCompare(a.credit.date));
}
