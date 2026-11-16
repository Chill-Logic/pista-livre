import type { EventBus } from "../ports/event-bus.port";
import type { PaymentWebhookEvent } from "../ports/payment-gateway.port";
import { mapAsaasStatus } from "./payment.entity";
import type { PaymentRepository } from "./payment.repository";

/**
 * Reconciles our payment records with provider webhook notifications. Unknown
 * payments are ignored (the provider may notify about charges we did not track)
 * rather than treated as errors.
 */
export class PaymentService {
  constructor(
    private readonly repo: PaymentRepository,
    private readonly events: EventBus,
  ) {}

  async syncFromWebhook(
    provider: string,
    event: PaymentWebhookEvent,
  ): Promise<void> {
    const payment = await this.repo.findByExternalId(
      provider,
      event.externalPaymentId,
    );
    if (!payment) return;

    // Deleted at the provider → remove locally and notify live screens. Salvo
    // a cobrança já PAGA aqui: é a que foi paga no cartão pelo link de
    // pagamento e removida no Asaas por nós (cobrança paga lá não se remove).
    if (event.eventType.includes("DELETED")) {
      if (payment.status === "RECEIVED" || payment.status === "CONFIRMED") return;
      await this.repo.deleteById(payment.id);
      this.events.publish({
        type: "payment.deleted",
        payload: {
          rentalId: payment.rentalId,
          paymentId: payment.id,
          customerId: payment.customerId,
        },
      });
      return;
    }

    const status = mapAsaasStatus(event.status);
    // On settlement (paid) we RECORD what/when was paid and keep the ORIGINAL
    // amount/dueDate intact (they feed inadimplência: paidValue vs amount,
    // paidAt vs dueDate). Other events (edited at the provider) patch the charge.
    const settled = status === "RECEIVED" || status === "CONFIRMED";
    const updated = await this.repo.updateDetails(
      payment.id,
      settled
        ? {
            status,
            paidValue: event.paidValue ?? event.value ?? undefined,
            netValue: event.netValue ?? undefined,
            paidAt: event.paidDate ? new Date(event.paidDate) : new Date(),
          }
        : {
            status,
            amount: event.value,
            dueDate: event.dueDate ? new Date(event.dueDate) : undefined,
          },
    );

    this.events.publish({
      type: "payment.updated",
      payload: {
        rentalId: updated.rentalId,
        paymentId: updated.id,
        status: updated.status,
        customerId: updated.customerId,
      },
    });
  }
}
