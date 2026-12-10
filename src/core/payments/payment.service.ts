import type { EventBus } from "../ports/event-bus.port";
import type { PaymentWebhookEvent } from "../ports/payment-gateway.port";
import { asaasChargeToPaymentPatch } from "./asaas-charge-patch";
import type { PaymentRepository } from "./payment.repository";

/** What else must happen, in the same request, when a charge changes. */
export interface PaymentSyncHooks {
  /** A rent charge changed or went away: redo the pix allocation of the rental. */
  rentChargesChanged?: (rentalId: string) => Promise<void>;
  /** A charge is now paid: e.g. its payment link becomes PAID. */
  chargeSettled?: (paymentId: string) => Promise<void>;
}

/**
 * Reconciles our payment records with provider webhook notifications. Unknown
 * payments are ignored (the provider may notify about charges we did not track)
 * rather than treated as errors. Everything that depends on the change runs
 * here, synchronously: a failure fails the webhook, which the provider retries
 * (and the webhook log re-claims).
 */
export class PaymentService {
  constructor(
    private readonly repo: PaymentRepository,
    private readonly events: EventBus,
    private readonly hooks: PaymentSyncHooks = {},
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

    // Deleted at the provider → remove locally and notify live screens. A
    // charge already PAID here is kept: the provider never deletes a paid
    // charge, so this is a charge paid on card through a payment link before
    // those were settled at the provider (they used to be removed there) — our
    // row is the only record of that money.
    if (event.eventType.includes("DELETED")) {
      if (payment.status === "RECEIVED" || payment.status === "CONFIRMED") {
        console.warn("[payments] provider deleted a charge paid here; kept", payment.id);
        return;
      }
      await this.repo.deleteById(payment.id);
      this.events.publish({
        type: "payment.deleted",
        payload: {
          rentalId: payment.rentalId,
          paymentId: payment.id,
          customerId: payment.customerId,
        },
      });
      if (payment.purpose === "RENT" && payment.rentalId) {
        await this.hooks.rentChargesChanged?.(payment.rentalId);
      }
      return;
    }

    // Same rule as the backfill (`asaasChargeToPaymentPatch`).
    const patch = asaasChargeToPaymentPatch(event.charge);
    const updated = await this.repo.updateDetails(payment.id, patch);

    if (payment.purpose === "RENT" && updated.rentalId) {
      await this.hooks.rentChargesChanged?.(updated.rentalId);
    }
    if (updated.status === "RECEIVED" || updated.status === "CONFIRMED") {
      await this.hooks.chargeSettled?.(updated.id);
    }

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
