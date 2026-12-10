import type { StatementPeriod, StatementService } from "@/core/statements/statement.service";
import { calendarPartsInBrasilia } from "@/core/shared/date";
import { ConflictError, ValidationError } from "@/core/shared/errors";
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
    /** Records WITHOUT a bank line (the legacy "already done" guess reads only these). */
    recorded: ReconRecorded[];
  }>;
}

/**
 * Which bank line became which record. A receipt (`RentReceipt.bankKey`) or a
 * settlement (`Payment.bankKey`) RECORDS the line it came from, and the unique
 * index on each makes using the same pix twice impossible.
 */
export interface BankLinkPort {
  /** The keys (among these) already tied to a receipt or to a PAID charge. */
  linkedKeys(bankKeys: string[]): Promise<Set<string>>;
  /** Ties the line to the charge before settling it. ConflictError when the line or the charge is taken. */
  claimPayment(paymentId: string, bankKey: string): Promise<void>;
  /** Undoes the claim (the settlement failed). */
  releasePayment(paymentId: string, bankKey: string): Promise<void>;
}

/** The existing doors a reconciliation goes through (the service only adds the link). */
export interface ReconciliationActions {
  /** "Pix recebido" of a daily rental, recording the bank line (unique). */
  registerReceipt(input: {
    rentalId: string;
    amount: number;
    receivedAt: string;
    notes: string | null;
    createdByUserId: string | null;
    bankKey: string;
  }): Promise<void>;
  /** "Dar baixa" on a charge (the billing service; the link is claimed before). */
  settleCharge(paymentId: string, input: { paidValue: number; paidAt: string; notifyCustomer?: boolean }): Promise<void>;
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
  /** The statement came incomplete (e.g. without payers): suggestions may be missing. */
  warnings: string[];
}

/** Accepting a suggestion: which line, which target, and the money as it fell. */
export interface AcceptReconciliationInput {
  bankKey: string;
  /** `receipt:<rentalId>` or `settle:<paymentId>`. */
  targetKey: string;
  amount: number;
  /** YYYY-MM-DD (the day the pix fell). */
  date: string;
  payerName?: string | null;
  notifyCustomer?: boolean;
  userId: string | null;
  /** Who accepted, for the receipt's note ("tela" / "Livrinho"). */
  via?: "screen" | "assistant";
}

/** Last 15 days by default: older pix were dealt with, or will be dismissed once. */
export const DEFAULT_WINDOW_DAYS = 15;
const TARGET_KEY = /^(line|receipt:[\w-]+|settle:[\w-]+)$/;
const ACCEPT_TARGET = /^(receipt|settle):([\w-]+)$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/**
 * Bank reconciliation (pix in the Inter → our charges), as suggestions only.
 * Reads the same statement the Financeiro shows (notes, internal transfers
 * already marked), keeps the incoming pix of someone else, and asks the pure
 * matcher. Accepting goes through the existing doors (rent receipt / settle)
 * and RECORDS the bank line used, so "already reconciled" is a fact, not a
 * guess, and the same pix cannot be used twice.
 */
export class ReconciliationService {
  constructor(
    private readonly statements: StatementService,
    private readonly data: ReconciliationDataPort,
    private readonly dismissals: ReconciliationDismissalRepository,
    private readonly links: BankLinkPort,
    private readonly actions: ReconciliationActions,
  ) {}

  defaultPeriod(now = new Date()): StatementPeriod {
    const today = calendarPartsInBrasilia(now);
    const end = iso(today.year, today.month, today.day);
    const start = new Date(Date.UTC(today.year, today.month - 1, today.day - DEFAULT_WINDOW_DAYS));
    return { start: start.toISOString().slice(0, 10), end };
  }

  async suggestions(period: StatementPeriod = this.defaultPeriod()): Promise<ReconciliationView> {
    const view = await this.statements.load("INTER", period);
    if (view.error) return { period, suggestions: [], error: view.error, warnings: [] };

    const credits: BankCredit[] = view.lines
      .filter((l) => l.amount > 0 && l.date && l.counterpartyName && !l.internal && !l.internalSuggested)
      .map((l) => ({
        key: l.key,
        legacyKey: l.legacyKey,
        date: l.date as string,
        amount: l.amount,
        // The name as the bank sent it (the Inter masks the CPF, the name comes).
        payerName: l.counterpartyName as string,
      }));
    if (credits.length === 0) return { period, suggestions: [], error: null, warnings: view.warnings };

    const keys = [...credits.map((c) => c.key), ...credits.flatMap((c) => (c.legacyKey ? [c.legacyKey] : []))];
    const [data, dismissed, linked] = await Promise.all([
      this.data.load(period.start),
      this.dismissals.keysFor(keys),
      this.links.linkedKeys(keys),
    ]);
    return {
      period,
      suggestions: suggestReconciliations({ credits, ...data, linked, dismissed }),
      error: null,
      warnings: view.warnings,
    };
  }

  /**
   * Money that came into or left the Inter today (Brasília): every line,
   * matched or not, without transfers between our own accounts. For the
   * informational "Transação recebida"/"Transação enviada" notices.
   * `legacyKey` lets the notice recognise a line already told under the old key.
   */
  async todayMovements(now = new Date()): Promise<
    {
      key: string;
      legacyKey: string | null;
      endToEndId: string | null;
      amount: number;
      direction: "in" | "out";
      counterparty: string | null;
      pix: boolean;
    }[]
  > {
    const today = calendarPartsInBrasilia(now);
    const day = iso(today.year, today.month, today.day);
    const view = await this.statements.load("INTER", { start: day, end: day });
    // An error must not look like "no movement today" (the first round would mark nothing and then send the whole day).
    if (view.error) throw new Error(`extrato do Inter: ${view.error}`);
    return view.lines
      .filter((l) => l.amount !== 0 && l.date === day && !l.internal && !l.internalSuggested)
      .map((l) => ({
        key: l.key,
        legacyKey: l.legacyKey,
        endToEndId: l.endToEndId,
        amount: Math.abs(l.amount),
        direction: l.amount > 0 ? ("in" as const) : ("out" as const),
        counterparty: l.counterpartyName,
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

  /**
   * Accepts a suggestion from the screen: the pix becomes a "pix recebido" of
   * the daily rental, or settles the charge — and the record keeps the bank
   * line it came from. The same line twice (two clicks, two people, the
   * screen and the assistant) is refused by the unique link, with a clear
   * message; nothing is half-done (a failed settlement releases the line).
   */
  async accept(input: AcceptReconciliationInput): Promise<{ kind: "receipt" | "settle" }> {
    const bankKey = input.bankKey.trim();
    if (!bankKey || bankKey.length > 500) {
      throw new ValidationError("Linha do extrato inválida", { bankKey: "Linha do extrato inválida" });
    }
    const target = ACCEPT_TARGET.exec(input.targetKey);
    if (!target) throw new ValidationError("Sugestão inválida", { targetKey: "Sugestão inválida" });
    if (!(input.amount > 0)) throw new ValidationError("Informe o valor", { amount: "Informe o valor" });
    if (!ISO_DAY.test(input.date)) throw new ValidationError("Informe o dia do pix", { date: "Informe o dia do pix" });
    if ((await this.links.linkedKeys([bankKey])).has(bankKey)) throw alreadyReconciled();

    const [, kind, id] = target;
    if (kind === "receipt") {
      const who = input.payerName?.trim();
      await this.actions.registerReceipt({
        rentalId: id,
        amount: input.amount,
        receivedAt: input.date,
        notes:
          input.via === "assistant"
            ? `Pix${who ? ` de ${who}` : ""} (conciliado pelo Livrinho)`
            : `Conciliado do extrato do Inter${who ? ` — ${who}` : ""}`,
        createdByUserId: input.userId,
        bankKey,
      });
      return { kind: "receipt" };
    }

    await this.links.claimPayment(id, bankKey);
    try {
      await this.actions.settleCharge(id, {
        paidValue: input.amount,
        paidAt: input.date,
        notifyCustomer: input.notifyCustomer ?? false,
      });
    } catch (error) {
      await this.links.releasePayment(id, bankKey).catch(() => undefined);
      throw error;
    }
    return { kind: "settle" };
  }

  /**
   * The assistant's door (`conciliar_pix`): checks AGAIN, at confirmation
   * time, that the pix is still waiting and that the chosen option is still
   * offered (someone may have reconciled it on screen in between), then
   * accepts with the pix's own value and day.
   */
  async acceptSuggestion(input: {
    bankKey: string;
    targetKey: string;
    userId: string | null;
  }): Promise<{ kind: "receipt" | "settle"; suggestion: ReconSuggestion }> {
    const view = await this.suggestions();
    if (view.error) throw new ValidationError(`Não consegui ler o extrato do Inter agora: ${view.error}`);
    const suggestion = view.suggestions.find(
      (s) => s.credit.key === input.bankKey && s.targets.some((t) => t.key === input.targetKey),
    );
    if (!suggestion) {
      throw new ConflictError(
        "Esse pix não está mais esperando essa conciliação (já foi conciliado, ignorado ou a cobrança mudou). Veja pix_para_conciliar de novo.",
      );
    }
    const { kind } = await this.accept({
      bankKey: suggestion.credit.key,
      targetKey: input.targetKey,
      amount: suggestion.credit.amount,
      date: suggestion.credit.date,
      payerName: suggestion.credit.payerName,
      userId: input.userId,
      via: "assistant",
    });
    return { kind, suggestion };
  }
}

/** The message for a bank line already used (shared with the unique-index mapping). */
export function alreadyReconciled(): ConflictError {
  return new ConflictError("Este pix do extrato já foi conciliado (registrado ou usado numa baixa).", {
    bankKey: "Este pix do extrato já foi conciliado.",
  });
}

export { dismissKey, LINE_TARGET };
