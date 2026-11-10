export const PAYMENT_CARD_HOLDERS = ["COMPANY", "USER"] as const;
/** The company's card, or one of a team member (reimbursed outside). */
export type PaymentCardHolder = (typeof PAYMENT_CARD_HOLDERS)[number];

/** A card the company pays bills with. Only the last 4 digits are kept. */
export interface PaymentCard {
  id: string;
  name: string;
  lastDigits: string | null;
  holderType: PaymentCardHolder;
  holderUserId: string | null;
  /** The team member's name (USER), null for the company's card. */
  holderName: string | null;
  /** IOF + spread on a foreign-currency purchase (%). */
  foreignSurchargePercent: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Short label for lists: "Nubank PJ •••• 1234". */
export function paymentCardLabel(card: Pick<PaymentCard, "name" | "lastDigits">): string {
  return card.lastDigits ? `${card.name} •••• ${card.lastDigits}` : card.name;
}

/** How a cost/expense names its card. */
export interface PaymentCardRef {
  id: string;
  label: string;
  holderType: PaymentCardHolder;
  holderName: string | null;
}

export function paymentCardRef(card: PaymentCard | undefined): PaymentCardRef | null {
  if (!card) return null;
  return {
    id: card.id,
    label: paymentCardLabel(card),
    holderType: card.holderType,
    holderName: card.holderName,
  };
}
