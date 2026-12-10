import type { EventBus } from "../ports/event-bus.port";
import { isPaymentOpen } from "../payments/overdue";
import {
  MANUAL_PROVIDER,
  type Payment,
} from "../payments/payment.entity";
import type { PaymentRepository } from "../payments/payment.repository";
import { NotFoundError, ValidationError } from "../shared/errors";
import { todayCalendarInBrasilia } from "../shared/date";
import { calendarDateOf, openStatusOn } from "../payments/overdue";
import { allocateReceipts, type RentReceipt } from "./rent-receipt.entity";
import type { RentReceiptRepository } from "./rent-receipt.repository";
import type { RentalRepository } from "./rental.repository";

const CENT = 0.005;
const isOpen = (p: Payment) => isPaymentOpen(p);

/**
 * Pix recebidos fora do gateway por locação. O staff lança só o pix (valor e
 * dia); a baixa nas cobranças de aluguel é DERIVADA — distribuída da mais
 * antiga para a frente e refeita do zero a cada lançamento/exclusão, então
 * nunca existe baixa órfã de um pix apagado.
 *
 * Só toca cobrança de aluguel MANUAL (fora do Asaas) que está em aberto ou que
 * ela mesma quitou (`settledByReceipt`). Baixa manual e cobrança do Asaas têm
 * outra fonte da verdade e ficam como estão.
 */
export class RentReceiptService {
  constructor(
    private readonly receipts: RentReceiptRepository,
    private readonly payments: PaymentRepository,
    private readonly rentals: RentalRepository,
    private readonly events: EventBus,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Os pix da locação e o crédito que sobra depois de todas as cobranças. */
  async listForRental(
    rentalId: string,
  ): Promise<{ receipts: RentReceipt[]; credit: number }> {
    const [receipts, charges] = await Promise.all([
      this.receipts.listByRental(rentalId),
      this.payments.listByRental(rentalId),
    ]);
    const { credit } = allocateReceipts(allocatable(charges), receipts);
    return { receipts, credit };
  }

  async register(input: {
    rentalId: string;
    amount: number;
    receivedAt: string;
    notes?: string | null;
    createdByUserId?: string | null;
    /** The bank statement line (reconciliation): the same line twice is refused. */
    bankKey?: string | null;
  }): Promise<RentReceipt> {
    const rental = await this.rentals.findById(input.rentalId);
    if (!rental) throw new NotFoundError("Rental", input.rentalId);
    if (!(input.amount > 0)) throw new ValidationError("Informe o valor do pix");
    if (!input.receivedAt) throw new ValidationError("Informe o dia do pix");

    const receipt = await this.receipts.create({
      rentalId: rental.id,
      amount: input.amount,
      receivedAt: new Date(input.receivedAt),
      notes: input.notes?.trim() || null,
      createdByUserId: input.createdByUserId ?? null,
      bankKey: input.bankKey ?? null,
    });
    await this.reallocate(rental.id);
    return receipt;
  }

  /** Pix lançado errado: some, e as baixas que ele dava são refeitas. */
  async remove(id: string): Promise<void> {
    const receipt = await this.receipts.findById(id);
    if (!receipt) throw new NotFoundError("Pix", id);
    await this.receipts.delete(id);
    await this.reallocate(receipt.rentalId);
  }

  /**
   * Refaz a distribuição da locação. Chamado também quando uma cobrança de
   * aluguel nasce ou some — é assim que o crédito paga a próxima cobrança.
   * Só grava o que mudou.
   */
  async reallocate(rentalId: string): Promise<void> {
    const [receipts, charges] = await Promise.all([
      this.receipts.listByRental(rentalId),
      this.payments.listByRental(rentalId),
    ]);
    const target = allocatable(charges);
    if (!receipts.length && !target.some((c) => c.settledByReceipt)) return;
    const today = todayCalendarInBrasilia(this.now());

    const settled = new Map(
      allocateReceipts(target, receipts).settlements.map((s) => [s.chargeId, s]),
    );

    let changed = false;
    for (const charge of target) {
      const s = settled.get(charge.id);
      const next = s
        ? {
            // Parcial também fica "recebida": o que faltou aparece como falta
            // (mesma leitura do recebido por menos), e o próximo pix completa.
            status: "RECEIVED" as const,
            paidValue: s.paid,
            netValue: s.paid,
            paidAt: s.paidAt,
            settledByReceipt: true,
          }
        : {
            // Sem pix que a cubra: volta a ABERTA — vencida, se o dia passou
            // (nunca "pendente" com o vencimento no passado).
            status: openStatusOn(charge.dueDate, calendarDateOf(today)),
            paidValue: null,
            netValue: null,
            paidAt: null,
            settledByReceipt: false,
          };
      if (sameSettlement(charge, next)) continue;
      await this.payments.updateDetails(charge.id, next);
      changed = true;
    }

    if (changed) {
      this.events.publish({
        type: "payment.updated",
        payload: {
          rentalId,
          paymentId: target[0]?.id ?? "",
          status: "RECEIVED",
          customerId: target[0]?.customerId ?? null,
        },
      });
    }
  }
}

/**
 * Cobranças que a distribuição pode quitar, da mais antiga para a frente:
 * aluguel manual em aberto ou já quitado por pix registrado.
 */
function allocatable(charges: Payment[]): (Payment & { dueDate: Date })[] {
  return (
    charges.filter(
      (c) =>
        c.purpose === "RENT" &&
        c.provider === MANUAL_PROVIDER &&
        c.dueDate != null &&
        (c.settledByReceipt || isOpen(c)),
    ) as (Payment & { dueDate: Date })[]
  ).sort(
    (a, b) =>
      new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime() ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  );
}

function sameSettlement(
  c: Payment,
  next: {
    status: string;
    paidValue: number | null;
    paidAt: Date | null;
    settledByReceipt: boolean;
  },
): boolean {
  return (
    c.status === next.status &&
    c.settledByReceipt === next.settledByReceipt &&
    Math.abs((c.paidValue ?? 0) - (next.paidValue ?? 0)) < CENT &&
    (c.paidAt?.getTime() ?? null) === (next.paidAt?.getTime() ?? null)
  );
}
