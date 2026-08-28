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

    const status = mapAsaasStatus(event.status);
    const updated = await this.repo.updateStatus(payment.id, status);

    this.events.publish({
      type: "payment.updated",
      payload: {
        rentalId: updated.rentalId,
        paymentId: updated.id,
        status: updated.status,
      },
    });
  }
}
