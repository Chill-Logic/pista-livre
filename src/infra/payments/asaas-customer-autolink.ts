import type { PrismaClient } from "@prisma/client";
import { isRealCustomer } from "@/core/customers/counts-in-metrics";
import type { DomainEvent } from "@/core/shared/domain-events";
import { REAL_CUSTOMER } from "@/infra/db/metrics-scope";
import { isRealRental } from "@/core/rentals/rental-status-sets";

/** The rental is real (live or returned — not a draft, not given up). */
const LIVE_RENTAL = isRealRental;

/**
 * Who registered through the public flow (pré-cadastro / questionário) is NOT
 * pushed to Asaas on purpose — a leaked link must not create someone at the
 * payment gateway. But once the operation commits to the person, they must be
 * there, or charges and NF fail later: a rental that is created (or leaves the
 * draft) and a signature request that is sent link the customer to Asaas.
 *
 * Listens to the domain events, so it covers every path (webapp, Livrinho/MCP,
 * old pages). Best-effort and only for customers NOT linked yet: a provider
 * failure never undoes the action — the customer screen keeps the "Vincular ao
 * Asaas" button for that. Test customers are left alone.
 */
export class AsaasCustomerAutolink {
  constructor(
    private readonly db: PrismaClient,
    private readonly push: (customerId: string) => Promise<void>,
    /** Applies the notification template of the rental's periodicity (best-effort). */
    private readonly applyTemplate?: (customerId: string, ratePeriod: string) => Promise<unknown>,
  ) {}

  handle(event: DomainEvent): void {
    void this.run(event).catch((error) =>
      console.warn("[asaas] vínculo automático do cliente falhou:", error),
    );
  }

  private async run(event: DomainEvent): Promise<void> {
    if (
      event.type === "rental.created" ||
      event.type === "rental.status_changed" ||
      event.type === "rental.period_changed"
    ) {
      const rental = await this.db.rental.findUnique({
        where: { id: event.payload.id },
        select: { status: true, customerId: true, ratePeriod: true },
      });
      if (!rental || !LIVE_RENTAL(rental.status)) return;
      await this.ensure([rental.customerId]);
      await this.template(rental.customerId, rental.ratePeriod);
      return;
    }
    if (event.type === "signature.updated" && event.payload.status === "SENT") {
      const signers = await this.db.signatureRequestSigner.findMany({
        where: { requestId: event.payload.requestId, customerId: { not: null } },
        select: { customerId: true },
      });
      await this.ensure(signers.map((s) => s.customerId as string));
    }
  }

  /**
   * The customer's Asaas notifications follow the rental's periodicity
   * (weekly/monthly/daily templates). Only for linked, real customers.
   */
  private async template(customerId: string, ratePeriod: string): Promise<void> {
    if (!this.applyTemplate) return;
    const c = await this.db.customer.findUnique({
      where: { id: customerId },
      select: { asaasCustomerId: true, isTest: true },
    });
    if (!c?.asaasCustomerId || !isRealCustomer(c)) return;
    try {
      await this.applyTemplate(customerId, ratePeriod);
    } catch (error) {
      console.warn(`[asaas] modelo de notificações não aplicado ao cliente ${customerId}:`, error);
    }
  }

  private async ensure(customerIds: string[]): Promise<void> {
    const pending = await this.db.customer.findMany({
      where: { id: { in: [...new Set(customerIds)] }, asaasCustomerId: null, ...REAL_CUSTOMER },
      select: { id: true },
    });
    for (const { id } of pending) {
      try {
        await this.push(id);
      } catch (error) {
        console.warn(`[asaas] não deu para vincular o cliente ${id}:`, error);
      }
    }
  }
}
