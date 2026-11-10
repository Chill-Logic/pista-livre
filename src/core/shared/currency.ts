/** Currency of a cost. The cash is always in reais (BRL). */
export const CURRENCIES = ["BRL", "USD", "EUR"] as const;
export type Currency = (typeof CURRENCIES)[number];

/** The currencies that are converted to reais. */
export const FOREIGN_CURRENCIES = ["USD", "EUR"] as const;
export type ForeignCurrency = (typeof FOREIGN_CURRENCIES)[number];

export const isForeignCurrency = (c: Currency): c is ForeignCurrency => c !== "BRL";

/**
 * How a company bill is paid. Bookkeeping only (the money leaves outside the
 * system). Not `PaymentMethod`, which is how a CUSTOMER pays a charge.
 */
export const EXPENSE_PAYMENT_METHODS = [
  "PIX",
  "BOLETO",
  "CREDIT_CARD",
  "DEBIT_CARD",
  "AUTO_DEBIT",
  "TRANSFER",
  "CASH",
] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

/** Methods that go through a registered card. */
export const usesCard = (m: ExpensePaymentMethod | null): boolean =>
  m === "CREDIT_CARD" || m === "DEBIT_CARD";
