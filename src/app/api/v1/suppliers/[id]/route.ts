import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/suppliers/:id → the supplier + linked vehicles with the value FOR
 * EACH vehicle (the one that counts in the projection) + documents.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const s = await container.suppliers.getById(id); // 404 if missing
    const [links, documents] = await Promise.all([
      container.suppliers.linksBySupplier(id),
      container.documents.listByOwner("SUPPLIER", id),
    ]);

    return NextResponse.json({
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
    });
  },
);
