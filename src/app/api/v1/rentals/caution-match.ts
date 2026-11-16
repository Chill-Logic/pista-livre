import { cautionChargeLabels, matchCautionCharges } from "@/core/rentals/caution-plan";
import { container } from "@/infra/container";

/** The rental's caução charges, as the plan matching reads them. */
async function cautionCharges(rentalId: string) {
  return (await container.billing.listStoredChargesByRental(rentalId))
    .filter((c) => c.purpose === "CAUTION" && c.dueDate)
    .map((c) => ({
      amount: c.amount,
      // A parcela que a cobrança paga: o "referente a" (empurrada para o dia
      // útil) ou o próprio vencimento.
      dueDate: new Date((c.referenceDate ?? c.dueDate) as Date).toISOString().slice(0, 10),
      status: c.status,
    }));
}

/**
 * Which caução rows of the rental are already charged — by the same day or,
 * charged on another day, by the same amount (`matchCautionCharges`) — and
 * the label each one goes out with ("Parcela 2/4", "Entrada"…, see
 * `cautionChargeLabels`). The plan preview and the emission use this one
 * answer, so the button never offers (nor emits) a parcel that already went
 * out, and the description is the same wherever it is emitted from.
 */
export async function cautionRowsState(
  rentalId: string,
  items: readonly { amount: number; dueDate: string; label?: string | null }[],
): Promise<{ emitted: boolean[]; labels: (string | null)[] }> {
  const charges = await cautionCharges(rentalId);
  return {
    emitted: matchCautionCharges(items, charges),
    labels: cautionChargeLabels(
      items.map((i) => ({ ...i, label: i.label ?? "" })),
      charges,
    ),
  };
}
