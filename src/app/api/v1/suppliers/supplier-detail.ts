import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { monthKeyOf } from "@/core/shared/month";
import type { Supplier } from "@/core/suppliers/supplier.entity";

/** The fields every supplier DTO carries (list and detail). */
export function supplierBaseDto(s: Supplier) {
  return {
    id: s.id,
    name: s.name,
    scope: s.scope,
    monthlyAmount: s.monthlyAmount,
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
  const [links, documents] = await Promise.all([
    container.suppliers.linksBySupplier(id),
    container.documents.listByOwner("SUPPLIER", id),
  ]);

  return {
    ...supplierBaseDto(s),
    updatedAt: s.updatedAt,
    vehicles: links.map((l) => ({
      linkId: l.id,
      vehicle: { id: l.vehicleId, plate: l.plate, label: l.vehicleLabel },
      monthlyAmount: l.monthlyAmount,
      active: l.active,
    })),
    /** Σ per-vehicle values of the active links (the real monthly cost). */
    vehiclesMonthlyTotal:
      Math.round(
        links.filter((l) => l.active).reduce((sum, l) => sum + l.monthlyAmount, 0) * 100,
      ) / 100,
    documents: documents.map(toDocumentDto),
  };
}
