import { container } from "@/infra/container";
import { matchesTemplate } from "@/core/payments/notification-template";

/**
 * The customer's Asaas notifications for the screen: the raw list (`items`,
 * kept for older clients), the same read as the 8 template blocks (`slots`)
 * which template their live rental calls for (`suggestedPeriod`) and whether
 * ALL of them are switched off (`allDisabled`, Asaas `notificationDisabled`).
 * Not linked → linked:false; Asaas down → `error`.
 */
export async function customerNotificationsView(customerId: string) {
  const customer = await container.customers.getById(customerId);
  const linked = Boolean(customer.asaasCustomerId);
  const suggestedPeriod = await container.asaasNotificationTemplates.periodForCustomer(customerId);
  if (!customer.asaasCustomerId) {
    return {
      items: [],
      slots: null,
      linked,
      suggestedPeriod,
      matchesSuggested: false,
      allDisabled: false,
      error: null,
    };
  }
  try {
    const items = await container.billing.listNotifications(customerId);
    const slots = await container.asaasNotificationTemplates.currentOf(customer.asaasCustomerId);
    const allDisabled = await container.asaasNotificationTemplates.disabledOf(customer.asaasCustomerId);
    // Already on the live rental template: the screen does not offer to apply it.
    const matchesSuggested = suggestedPeriod
      ? matchesTemplate(slots, await container.asaasNotificationTemplates.get(suggestedPeriod))
      : false;
    return { items, slots, linked, suggestedPeriod, matchesSuggested, allDisabled, error: null };
  } catch (e) {
    return {
      items: [],
      slots: null,
      linked,
      suggestedPeriod,
      matchesSuggested: false,
      allDisabled: false,
      error: (e as Error).message || "Asaas indisponível",
    };
  }
}
