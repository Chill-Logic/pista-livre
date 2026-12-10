import { NotFoundError, ValidationError } from "../shared/errors";
import { todayCalendarInBrasilia } from "../shared/date";
import { fineAdjustmentReason, fineReview, type FineReview, givableAmount } from "./fine-review";
import type { Payment } from "./payment.entity";

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Asaas won't take a charge below R$ 5: a discount that would go under waits for the next one. */
const MIN_CHARGE = 5;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** "Desconto referente ao ajuste da multa de 05/11 (2%): R$ 128,00" — a line of the charge's description. */
export function discountLine(d: Pick<ChargeDiscount, "reason" | "amount">): string {
  const reason = d.reason.charAt(0).toLowerCase() + d.reason.slice(1);
  return `Desconto referente ao ${reason}: ${brl.format(d.amount).replace(/\u00a0/g, " ")}`;
}

export type ChargeDiscountStatus = "PENDING" | "APPLIED" | "CANCELLED";

/** A discount owed on a future rent charge, born from another charge (one per source charge). */
export interface ChargeDiscount {
  id: string;
  rentalId: string;
  customerId: string | null;
  sourcePaymentId: string;
  amount: number;
  reason: string;
  status: ChargeDiscountStatus;
  appliedPaymentId: string | null;
  rentCreditId: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  appliedAt: Date | null;
}

export interface ChargeDiscountStore {
  findBySource(paymentId: string): Promise<ChargeDiscount | null>;
  listBySources(paymentIds: string[]): Promise<ChargeDiscount[]>;
  listPending(rentalId: string): Promise<ChargeDiscount[]>;
  listPendingAll(): Promise<ChargeDiscount[]>;
  create(data: Omit<ChargeDiscount, "id" | "createdAt" | "appliedAt" | "appliedPaymentId" | "rentCreditId" | "status">): Promise<ChargeDiscount>;
  markApplied(id: string, data: { appliedPaymentId: string; rentCreditId: string | null }): Promise<void>;
}

/** Charges with a late fee above the rule, with who and which rental (the screen's list). */
export interface FineReviewCandidate {
  payment: Payment;
  customerName: string | null;
  rentalCode: string | null;
}

export interface FineReviewSource {
  candidates(ruleFinePercent: number): Promise<FineReviewCandidate[]>;
}

/** What the service needs from billing and rentals (kept narrow: easy to fake in tests). */
export interface ChargeDiscountDeps {
  store: ChargeDiscountStore;
  source: FineReviewSource;
  findPayment(id: string): Promise<Payment | null>;
  listRentalCharges(rentalId: string): Promise<Payment[]>;
  updateChargeAmount(paymentId: string, amount: number, dueDate: string, descriptionLine: string): Promise<void>;
  updateChargeFine(paymentId: string, finePercent: number): Promise<void>;
  addRentCredit(
    rentalId: string,
    credit: { date: string; amount: number; reason: string; showInReport: boolean },
  ): Promise<{ id: string } | null>;
  ruleFinePercent: number;
  today?: () => Date;
}

export interface FineReviewItem {
  paymentId: string;
  rentalId: string | null;
  rentalCode: string | null;
  customerId: string | null;
  customerName: string | null;
  dueDate: string | null;
  paidAt: string | null;
  amount: number;
  review: FineReview;
  /** Paid ones: the discount already given (or waiting for the next charge). */
  discount: { status: ChargeDiscountStatus; amount: number; appliedPaymentId: string | null } | null;
  /** What can be given back now (`givableAmount`); 0 = nothing to act on. */
  givable: number;
}

const isOpenRent = (p: Payment) => p.purpose === "RENT" && (p.status === "PENDING" || p.status === "OVERDUE");

/**
 * The late fees above the house rule (2% since 21/11/2026), fixed with one
 * click each: an open charge has its fee lowered (Asaas too); a paid one
 * gives the excess back on the rental's NEXT rent charge — lowered right away
 * if it exists, or when the rent robot emits it — with a rent discount
 * (rentCredits) of the same amount so the statement closes. One discount per
 * source charge, never twice.
 */
export class ChargeDiscountService {
  constructor(private readonly deps: ChargeDiscountDeps) {}

  private today() {
    return this.deps.today?.() ?? todayCalendarInBrasilia();
  }

  async list(): Promise<FineReviewItem[]> {
    const rule = this.deps.ruleFinePercent;
    const reviewed = (await this.deps.source.candidates(rule))
      .map((c) => ({ c, review: fineReview(c.payment, rule, this.today()) }))
      .filter((x): x is { c: FineReviewCandidate; review: FineReview } => x.review !== null);
    const discounts = await this.deps.store.listBySources(reviewed.map((x) => x.c.payment.id));
    const bySource = new Map(discounts.map((d) => [d.sourcePaymentId, d]));
    return reviewed.map(({ c, review }) => {
      const d = bySource.get(c.payment.id);
      return {
        paymentId: c.payment.id,
        rentalId: c.payment.rentalId,
        rentalCode: c.rentalCode,
        customerId: c.payment.customerId,
        customerName: c.customerName,
        dueDate: c.payment.dueDate ? iso(c.payment.dueDate) : null,
        paidAt: c.payment.paidAt ? iso(c.payment.paidAt) : null,
        amount: c.payment.amount,
        review,
        discount: d ? { status: d.status, amount: d.amount, appliedPaymentId: d.appliedPaymentId } : null,
        givable: givableAmount(review, Boolean(d)),
      };
    });
  }

  /** Open charge: lower the fee to the rule (here and at Asaas). */
  async adjustOpen(paymentId: string): Promise<void> {
    const p = await this.deps.findPayment(paymentId);
    if (!p) throw new NotFoundError("Cobrança", paymentId);
    const review = fineReview(p, this.deps.ruleFinePercent, this.today());
    if (review?.kind !== "open") throw new ValidationError("Esta cobrança não está em aberto com multa acima da regra.");
    if (review.overdue) {
      throw new ValidationError(
        "A cobrança já venceu e o Asaas não deixa mudar a multa. Se for paga com a multa antiga, a diferença aparece em Multas acima da regra para descontar na próxima cobrança.",
      );
    }
    await this.deps.updateChargeFine(paymentId, this.deps.ruleFinePercent);
  }

  /**
   * Paid charge (or an overdue one still carrying the old fee): give the
   * excess back on the next rent charge of the rental. Applied now when it
   * exists; otherwise kept PENDING for the robot.
   */
  async discountNext(paymentId: string, userId: string | null): Promise<{ status: ChargeDiscountStatus; amount: number; appliedTo: string | null }> {
    const p = await this.deps.findPayment(paymentId);
    if (!p) throw new NotFoundError("Cobrança", paymentId);
    if (!p.rentalId) throw new ValidationError("A cobrança não é de uma locação: não há próxima cobrança para descontar.");
    const review = fineReview(p, this.deps.ruleFinePercent, this.today());
    // Paid: the excess actually charged. Overdue and still open: the fee
    // difference, given in advance (Asaas won't lower the fee of an overdue
    // charge); once it is paid the same discount shows as already given.
    const advance = review?.kind === "open" && review.overdue;
    if (review?.kind !== "paid" && !advance) {
      throw new ValidationError(
        review?.kind === "open"
          ? "A cobrança ainda não venceu: ajuste a multa para a regra em vez de descontar."
          : "Não há multa acima da regra para devolver nesta cobrança.",
      );
    }
    if (await this.deps.store.findBySource(paymentId)) throw new ValidationError("A multa a mais desta cobrança já foi descontada.");
    const discount = await this.deps.store.create({
      rentalId: p.rentalId,
      customerId: p.customerId,
      sourcePaymentId: p.id,
      amount: review!.excess,
      reason: fineAdjustmentReason(p, this.deps.ruleFinePercent),
      createdByUserId: userId,
    });
    const next = (await this.deps.listRentalCharges(p.rentalId))
      .filter((c) => isOpenRent(c) && c.dueDate && c.dueDate >= this.today() && c.amount - discount.amount >= MIN_CHARGE)
      .sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime())[0];
    if (!next) return { status: "PENDING", amount: discount.amount, appliedTo: null };
    await this.deps.updateChargeAmount(next.id, round2(next.amount - discount.amount), iso(next.dueDate!), discountLine(discount));
    await this.commit(discount, next);
    return { status: "APPLIED", amount: discount.amount, appliedTo: next.id };
  }

  /**
   * The rent robot (or a manual emission) is about to create a rent charge:
   * the pending discounts of the rental that fit come off its amount. Read
   * only — billing TAKES them (marks applied + the rent discount) in the same
   * transaction that creates the charge, and gives them back if it fails.
   */
  async takeForNewRentCharge(
    rentalId: string,
    amount: number,
  ): Promise<{ amount: number; lines: string[]; items: { id: string; amount: number; reason: string }[] } | null> {
    const pending = await this.deps.store.listPending(rentalId);
    if (pending.length === 0) return null;
    let left = amount;
    const taken: ChargeDiscount[] = [];
    for (const d of pending) {
      if (left - d.amount < MIN_CHARGE) continue;
      left = round2(left - d.amount);
      taken.push(d);
    }
    if (taken.length === 0) return null;
    return {
      amount: left,
      lines: taken.map(discountLine),
      items: taken.map((d) => ({ id: d.id, amount: d.amount, reason: d.reason })),
    };
  }

  /** The discount landed on `charge`: rent discount on its cycle + applied. */
  private async commit(d: ChargeDiscount, charge: Payment): Promise<void> {
    const credit = await this.deps.addRentCredit(d.rentalId, {
      date: iso(charge.referenceDate ?? charge.dueDate ?? this.today()),
      amount: d.amount,
      reason: d.reason,
      showInReport: true,
    });
    await this.deps.store.markApplied(d.id, { appliedPaymentId: charge.id, rentCreditId: credit?.id ?? null });
  }
}
