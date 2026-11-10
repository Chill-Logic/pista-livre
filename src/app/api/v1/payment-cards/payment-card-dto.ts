import { paymentCardLabel, type PaymentCard } from "@/core/payment-cards/payment-card.entity";
export { paymentCardRef } from "@/core/payment-cards/payment-card.entity";
import { container } from "@/infra/container";

/** A card (GET/POST/PUT /payment-cards). */
export function toPaymentCardDto(card: PaymentCard) {
  return {
    id: card.id,
    name: card.name,
    lastDigits: card.lastDigits,
    /** "Nubank PJ •••• 1234". */
    label: paymentCardLabel(card),
    holderType: card.holderType,
    holder: card.holderUserId ? { id: card.holderUserId, name: card.holderName ?? "" } : null,
    foreignSurchargePercent: card.foreignSurchargePercent,
    active: card.active,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  };
}

/** Everything a list of costs needs to convert and name the cards (2 queries). */
export async function loadFx() {
  const [table, cards] = await Promise.all([
    container.exchangeRates.table(),
    container.paymentCards.list(),
  ]);
  return { table, cards: new Map(cards.map((c) => [c.id, c])) };
}

export type LoadedFx = Awaited<ReturnType<typeof loadFx>>;
