import { matchCautionCharges } from "@/core/rentals/caution-plan";
import { container } from "@/infra/container";

/**
 * Which caução rows of the rental are already charged — by the same day or,
 * charged on another day, by the same amount (`matchCautionCharges`). The plan
 * preview and the emission use this one answer, so the button never offers
 * (nor emits) a parcel that already went out on a different date.
 */
export async function cautionRowsEmitted(
  rentalId: string,
  items: readonly { amount: number; dueDate: string }[],
): Promise<boolean[]> {
  const charges = (await container.billing.listStoredChargesByRental(rentalId))
    .filter((c) => c.purpose === "CAUTION" && c.dueDate)
    .map((c) => ({
      amount: c.amount,
      dueDate: new Date(c.dueDate as Date).toISOString().slice(0, 10),
      status: c.status,
    }));
  return matchCautionCharges(items, charges);
}
