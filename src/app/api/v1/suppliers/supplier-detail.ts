import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { loadFx, paymentCardRef, type LoadedFx } from "@/app/api/v1/payment-cards/payment-card-dto";
import { conversionFor, toBrl } from "@/core/exchange-rates/fx";
import { monthKeyOf } from "@/core/shared/month";
import type { Supplier } from "@/core/suppliers/supplier.entity";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The fields every supplier DTO carries (list and detail). */
export function supplierBaseDto(s: Supplier, fx: LoadedFx) {
  return {
    id: s.id,
    name: s.name,
    scope: s.scope,
    /** In `currency`. */
    monthlyAmount: s.monthlyAmount,
    /** `monthlyAmount` in reais (the same when BRL; null = no rate yet). */
    monthlyAmountBrl: toBrl(fx.table, s.monthlyAmount, s),
    currency: s.currency,
    /** Today's rate + the card's surcharge (null when BRL). */
    conversion: conversionFor(fx.table, s),
    paymentMethod: s.paymentMethod,
    paymentCard: paymentCardRef(s.paymentCardId ? fx.cards.get(s.paymentCardId) : undefined),
    active: s.active,
    billing: s.billing,
    dueDay: s.dueDay,
    /** "YYYY-MM" — the first month it shows in the month's bills. */
    startsOn: s.startsOn ? monthKeyOf(s.startsOn) : null,
    /** "YYYY-MM" — the last month it applies (null = no end). */
    endsOn: s.endsOn ? monthKeyOf(s.endsOn) : null,
    createdAt: s.createdAt,
  };
}

/** Supplier detail (GET, and the answer of the writes). */
export async function supplierDetail(id: string) {
  const s = await container.suppliers.getById(id); // 404 if missing
  const [links, documents, fx] = await Promise.all([
    container.suppliers.linksBySupplier(id),
    container.documents.listByOwner("SUPPLIER", id),
    loadFx(),
  ]);
  const vehiclesMonthlyTotal = round2(
    links.filter((l) => l.active).reduce((sum, l) => sum + l.monthlyAmount, 0),
  );

  return {
    ...supplierBaseDto(s, fx),
    updatedAt: s.updatedAt,
    vehicles: links.map((l) => ({
      linkId: l.id,
      vehicle: { id: l.vehicleId, plate: l.plate, label: l.vehicleLabel },
      monthlyAmount: l.monthlyAmount,
      monthlyAmountBrl: toBrl(fx.table, l.monthlyAmount, s),
      active: l.active,
    })),
    /** Σ per-vehicle values of the active links (the real monthly cost). */
    vehiclesMonthlyTotal,
    vehiclesMonthlyTotalBrl: toBrl(fx.table, vehiclesMonthlyTotal, s),
    documents: documents.map(toDocumentDto),
  };
}
