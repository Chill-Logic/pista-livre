import type { PrismaClient, Prisma } from "@prisma/client";
import { LIVE_RENTAL_STATUSES } from "@/core/rentals/rental-status-sets";
import {
  normalizeTemplate,
  templateFromAsaas,
  templatePeriodFor,
  templateUpdates,
  TEMPLATE_PERIODS,
  type NotificationTemplate,
  type TemplatePeriod,
} from "@/core/payments/notification-template";
import type { BillingService } from "@/core/payments/billing.service";
import type { PaymentGateway } from "@/core/ports/payment-gateway.port";
import type { PaymentReadPort } from "@/core/ports/payment-read.port";
import { ValidationError } from "@/core/shared/errors";

/** Rentals that decide which template a customer gets (the live ones). */
const LIVE = LIVE_RENTAL_STATUSES;

/**
 * The Asaas notification templates (one per rental periodicity) and applying
 * them to a customer. Asaas keeps the setting on the CUSTOMER; the operation
 * wants it by how the rental bills — so the customer gets the template of
 * their most recent live rental, automatically (rental created/activated,
 * periodicity changed) or by the "Aplicar modelo" button.
 */
export class AsaasNotificationTemplates {
  constructor(
    private readonly db: PrismaClient,
    private readonly reader: Pick<
      PaymentReadPort,
      "listCustomerNotifications" | "customerNotificationsDisabled"
    >,
    private readonly gateway: Pick<
      PaymentGateway,
      "updateCustomerNotifications" | "setCustomerNotificationsDisabled"
    >,
  ) {}

  async get(period: TemplatePeriod): Promise<NotificationTemplate> {
    const row = await this.db.asaasNotificationTemplate.findUnique({ where: { period } });
    return normalizeTemplate(period, row?.slots);
  }

  async all(): Promise<{ period: TemplatePeriod; slots: NotificationTemplate; updatedAt: Date | null }[]> {
    const rows = await this.db.asaasNotificationTemplate.findMany();
    return TEMPLATE_PERIODS.map((period) => {
      const row = rows.find((r) => r.period === period);
      return { period, slots: normalizeTemplate(period, row?.slots), updatedAt: row?.updatedAt ?? null };
    });
  }

  async save(period: TemplatePeriod, slots: unknown, userId: string | null): Promise<NotificationTemplate> {
    const normalized = normalizeTemplate(period, slots);
    const data = { slots: normalized as unknown as Prisma.InputJsonValue, updatedByUserId: userId };
    await this.db.asaasNotificationTemplate.upsert({
      where: { period },
      update: data,
      create: { period, ...data },
    });
    return normalized;
  }

  /** The template a customer should have: their most recent live rental's periodicity (null = none). */
  async periodForCustomer(customerId: string): Promise<TemplatePeriod | null> {
    const rental = await this.db.rental.findFirst({
      where: { customerId, status: { in: LIVE as never } },
      orderBy: { startDate: "desc" },
      select: { ratePeriod: true },
    });
    return rental ? templatePeriodFor(rental.ratePeriod) : null;
  }

  /** What Asaas has for this customer today, read as template slots. */
  async currentOf(asaasCustomerId: string) {
    return templateFromAsaas(await this.reader.listCustomerNotifications(asaasCustomerId));
  }

  /** Whether ALL of the customer's billing notifications are off at Asaas. */
  async disabledOf(asaasCustomerId: string): Promise<boolean> {
    return this.reader.customerNotificationsDisabled(asaasCustomerId);
  }

  /**
   * "Desligar todas as notificações": one switch at Asaas, apart from the
   * per-event settings (they stay as they are and come back when it is turned
   * on again; applying a template does not turn it back on).
   */
  async setDisabled(customerId: string, disabled: boolean): Promise<void> {
    const customer = await this.db.customer.findUnique({
      where: { id: customerId },
      select: { asaasCustomerId: true },
    });
    if (!customer?.asaasCustomerId) {
      throw new ValidationError("Cliente ainda não vinculado ao Asaas: não há notificações para desligar.");
    }
    await this.gateway.setCustomerNotificationsDisabled(customer.asaasCustomerId, disabled);
  }

  /** Rewrites the customer's notifications at Asaas to match `slots` (a template or a hand edit). */
  async writeSlots(asaasCustomerId: string, slots: Partial<NotificationTemplate>): Promise<void> {
    const current = await this.reader.listCustomerNotifications(asaasCustomerId);
    await this.gateway.updateCustomerNotifications(asaasCustomerId, templateUpdates(slots, current));
  }

  /**
   * Applies the template to the customer. `period` absent = the one of their
   * live rental. Not linked to Asaas → 422 (nothing to configure there yet).
   */
  async applyToCustomer(customerId: string, period?: TemplatePeriod | null): Promise<TemplatePeriod> {
    const customer = await this.db.customer.findUnique({
      where: { id: customerId },
      select: { asaasCustomerId: true },
    });
    if (!customer?.asaasCustomerId) {
      throw new ValidationError("Cliente ainda não vinculado ao Asaas: vincule antes de aplicar o modelo.");
    }
    const chosen = period ?? (await this.periodForCustomer(customerId));
    if (!chosen) throw new ValidationError("O cliente não tem locação em andamento para escolher o modelo.");
    await this.writeSlots(customer.asaasCustomerId, await this.get(chosen));
    return chosen;
  }
}

export type { BillingService };
