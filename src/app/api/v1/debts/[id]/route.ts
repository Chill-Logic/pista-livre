import { NextResponse } from "next/server";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { actorName } from "@/app/api/v1/actor";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { debtPlanDto, toDebtListDto } from "../debt-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/debts/:id → the debt + plan of installments + payments (each with
 * its receipts) + the debt's documents + vehicle ref + who registered it.
 * Staff-only, read-only (no payment registration here — money stays with the
 * owner's decision).
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const today = todayCalendarInBrasilia();
    const debt = await container.debts.getById(id); // 404 if missing

    const [docs, paymentDocs, vehicle, createdByName] = await Promise.all([
      container.documents.listByOwner("DEBT", id),
      container.documents.listByOwnerIds("DEBT_PAYMENT", debt.payments.map((p) => p.id)),
      debt.vehicleId ? container.vehicles.getById(debt.vehicleId).catch(() => null) : null,
      actorName({ userId: debt.createdByUserId, customerId: null }),
    ]);

    return NextResponse.json({
      ...toDebtListDto(debt, today),
      notes: debt.notes,
      createdByName,
      vehicle: vehicle
        ? {
            id: vehicle.id,
            plate: vehicle.plate,
            label: `${vehicle.brand.name} ${vehicle.model.name}`,
          }
        : null,
      plan: debtPlanDto(debt, today),
      payments: debt.payments.map((p) => ({
        id: p.id,
        amount: p.amount,
        surcharge: p.surcharge,
        discount: p.discount,
        barcode: p.barcode,
        paidAt: p.paidAt,
        notes: p.notes,
        createdAt: p.createdAt,
        documents: paymentDocs.filter((d) => d.ownerId === p.id).map(toDocumentDto),
      })),
      documents: docs.map(toDocumentDto),
    });
  },
);
