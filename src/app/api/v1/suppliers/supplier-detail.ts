import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";

/** Supplier detail (GET, and the answer of the writes). */
export async function supplierDetail(id: string) {
  const s = await container.suppliers.getById(id); // 404 if missing
  const [links, documents] = await Promise.all([
    container.suppliers.linksBySupplier(id),
    container.documents.listByOwner("SUPPLIER", id),
  ]);

  return {
    id: s.id,
    name: s.name,
    scope: s.scope,
    monthlyAmount: s.monthlyAmount,
    active: s.active,
    createdAt: s.createdAt,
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
