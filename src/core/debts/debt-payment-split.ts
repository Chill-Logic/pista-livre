/**
 * How a payment of a debt installment splits into what pays the debt down and
 * what was late fee. Lives on the server (it used to be decided by the screen):
 * paying an installment with MORE than it asks for is the late fee — the
 * excess is "multa/juros pagos" and does not amortize. A value the person typed
 * for the fee always wins (including zero: "no fee, it was an advance").
 *
 * Pure, in cents: no float drift between the preview and the POST.
 */
export interface DebtPaymentSplit {
  /** The fee part of the amount (0 when none). */
  surcharge: number;
  /** True when the fee came from this rule (not typed by the person). */
  surchargeAuto: boolean;
  /** How much the amount passes the installment's open value (0 when it doesn't). */
  excess: number;
}

const cents = (value: number) => Math.round(value * 100);

export function splitDebtPayment(input: {
  amount: number;
  /** What the person typed for the fee; null/undefined = not typed. */
  surcharge?: number | null;
  /** What is still open on the chosen installment; null = not an installment ("outro valor"). */
  installmentDue?: number | null;
}): DebtPaymentSplit {
  const amount = Number.isFinite(input.amount) ? input.amount : 0;
  const due = input.installmentDue;
  const excess =
    due != null && Number.isFinite(due) && amount > 0 ? Math.max(0, cents(amount) - cents(due)) / 100 : 0;
  if (input.surcharge != null && Number.isFinite(input.surcharge)) {
    return { surcharge: input.surcharge, surchargeAuto: false, excess };
  }
  return { surcharge: excess, surchargeAuto: excess > 0, excess };
}
