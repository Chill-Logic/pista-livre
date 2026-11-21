import type { StatementPeriod, StatementService } from "@/core/statements/statement.service";
import { calendarPartsInBrasilia } from "@/core/shared/date";
import { ValidationError } from "@/core/shared/errors";
import {
  dismissKey,
  LINE_TARGET,
  suggestReconciliations,
  type BankCredit,
  type ReconCustomer,
  type ReconOpenCharge,
  type ReconRecorded,
  type ReconRental,
  type ReconSuggestion,
} from "./reconciliation";

/** What the matcher needs from our side (customers, rentals, open charges, money already recorded). */
export interface ReconciliationDataPort {
  load(since: string): Promise<{
    customers: ReconCustomer[];
    rentals: ReconRental[];
    openCharges: ReconOpenCharge[];
    recorded: ReconRecorded[];
  }>;
}

export interface ReconciliationDismissalRepository {
  /** `${bankKey}|${targetKey}` of everything dismissed for these lines. */
  keysFor(bankKeys: string[]): Promise<Set<string>>;
  dismiss(input: { bankKey: string; targetKey: string; userId: string | null }): Promise<void>;
}

export interface ReconciliationView {
  period: StatementPeriod;
  suggestions: ReconSuggestion[];
  /** The bank was down: the screen says so instead of showing "nada a conciliar". */
  error: string | null;
}

/** Last 15 days by default: older pix were dealt with, or will be dismissed once. */
export const DEFAULT_WINDOW_DAYS = 15;
const TARGET_KEY = /^(line|receipt:[\w-]+|settle:[\w-]+)$/;

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/**
 * Bank reconciliation (pix in the Inter → our charges), as suggestions only.
 * Reads the same statement the Financeiro shows (notes, internal transfers
 * already marked), keeps the incoming pix of someone else, and asks the pure
 * matcher. Accepting goes through the existing doors (rent receipt / settle).
 */
export class ReconciliationService {
  constructor(
    private readonly statements: StatementService,
    private readonly data: ReconciliationDataPort,
    private readonly dismissals: ReconciliationDismissalRepository,
  ) {}

  defaultPeriod(now = new Date()): StatementPeriod {
    const today = calendarPartsInBrasilia(now);
    const end = iso(today.year, today.month, today.day);
    const start = new Date(Date.UTC(today.year, today.month - 1, today.day - DEFAULT_WINDOW_DAYS));
    return { start: start.toISOString().slice(0, 10), end };
  }

  async suggestions(period: StatementPeriod = this.defaultPeriod()): Promise<ReconciliationView> {
    const view = await this.statements.load("INTER", period);
    if (view.error) return { period, suggestions: [], error: view.error };

    const credits: BankCredit[] = view.lines
      .filter((l) => l.amount > 0 && l.date && l.counterparty && !l.internal && !l.internalSuggested)
      .map((l) => ({
        key: l.key,
        date: l.date as string,
        amount: l.amount,
        // "Fulano · ***" — the name is what we have (the Inter masks the CPF).
        payerName: (l.counterparty as string).split(" · ")[0],
      }));
    if (credits.length === 0) return { period, suggestions: [], error: null };

    const [data, dismissed] = await Promise.all([
      this.data.load(period.start),
      this.dismissals.keysFor(credits.map((c) => c.key)),
    ]);
    return { period, suggestions: suggestReconciliations({ credits, ...data, dismissed }), error: null };
  }

  /**
   * Money that came into or left the Inter today (Brasília): every line,
   * matched or not, without transfers between our own accounts. For the
   * informational "Transação recebida"/"Transação enviada" notices.
   */
  async todayMovements(
    now = new Date(),
  ): Promise<{ key: string; amount: number; direction: "in" | "out"; counterparty: string | null; pix: boolean }[]> {
    const today = calendarPartsInBrasilia(now);
    const day = iso(today.year, today.month, today.day);
    const view = await this.statements.load("INTER", { start: day, end: day });
    // An error must not look like "no movement today" (the first round would mark nothing and then send the whole day).
    if (view.error) throw new Error(`extrato do Inter: ${view.error}`);
    return view.lines
      .filter((l) => l.amount !== 0 && l.date === day && !l.internal && !l.internalSuggested)
      .map((l) => ({
        key: l.key,
        amount: Math.abs(l.amount),
        direction: l.amount > 0 ? ("in" as const) : ("out" as const),
        counterparty: l.counterparty ? l.counterparty.split(" · ")[0] : null,
        pix: /pix/i.test(`${l.type ?? ""} ${l.originalDescription}`),
      }));
  }

  /** "Não é este" (a target) or "ignorar este pix" (`line`). Idempotent. */
  async dismiss(input: { bankKey: string; targetKey: string; userId: string | null }): Promise<void> {
    if (!input.bankKey.trim() || input.bankKey.length > 500) {
      throw new ValidationError("Linha do extrato inválida", { bankKey: "Linha do extrato inválida" });
    }
    if (!TARGET_KEY.test(input.targetKey)) {
      throw new ValidationError("Sugestão inválida", { targetKey: "Sugestão inválida" });
    }
    await this.dismissals.dismiss(input);
  }
}

export { dismissKey, LINE_TARGET };
