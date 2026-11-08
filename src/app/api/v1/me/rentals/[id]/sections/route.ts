import { NextResponse } from "next/server";
import {
  rentalFinancialVisible,
  rentalOperationalVisible,
} from "@/core/rentals/rental.entity";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { loadCustomerFinance } from "@/lib/customer-finance";
import { ownRental, toPortalChargeDto } from "../../../me-dto";

export const OPTIONS = preflight;

function isContractCategory(slug: string | undefined): boolean {
  return slug === "contrato" || (slug?.startsWith("contrato-") ?? false);
}

/**
 * GET /api/v1/me/rentals/:id/sections → everything the portal's rental page
 * shows, with the SAME progressive disclosure (rental.entity):
 * - contracts: always; CRLV: only while ACTIVE (the renter has the vehicle);
 * - charges: always (any charge on the rental can be seen/paid);
 * - invoices: AUTHORIZED only, from "Aguardando caução" on (`financialVisible`);
 * - reimbursements/inspections/maintenances/documents: from "Ativa" on
 *   (`operationalVisible`) — empty arrays before that.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    const rental = await ownRental(id, customer.id);
    const operational = rentalOperationalVisible(rental.status);

    const [rentalDocs, contracts, vehicleDocs, finance] = await Promise.all([
      container.documents.listByOwner("RENTAL", id),
      container.contracts.listByRental(id),
      rental.status === "ACTIVE"
        ? container.documents.listByOwner("VEHICLE", rental.vehicle.id)
        : Promise.resolve([]),
      loadCustomerFinance(customer.id, [rental], { rentalId: id }),
    ]);

    const contractPdfIds = new Set(
      contracts.map((c) => c.documentId).filter((v): v is string => Boolean(v)),
    );
    const isContract = (d: (typeof rentalDocs)[number]) =>
      contractPdfIds.has(d.id) || isContractCategory(d.category?.slug);

    const [inspections, maintenances, reimbursements] = operational
      ? await Promise.all([
          container.inspections.listByRental(id),
          container.maintenances.listByRental(id),
          container.reimbursements.listByRental(id),
        ])
      : [[], [], []];
    const [inspectionDocs, maintenanceDocs, reimbursementDocs] =
      await Promise.all([
        container.documents.listByOwnerIds("INSPECTION", inspections.map((i) => i.id)),
        container.documents.listByOwnerIds("MAINTENANCE", maintenances.map((m) => m.id)),
        container.documents.listByOwnerIds(
          "REIMBURSEMENT",
          reimbursements.map((r) => r.id),
        ),
      ]);
    const docsOf = (docs: typeof rentalDocs, ownerId: string) =>
      docs.filter((d) => d.ownerId === ownerId).map(toDocumentDto);

    // Newest-first list → the latest request per maintenance (any status).
    const latestReimbByMaintenance = new Map<string, (typeof reimbursements)[number]>();
    for (const r of reimbursements) {
      if (r.maintenanceId && !latestReimbByMaintenance.has(r.maintenanceId)) {
        latestReimbByMaintenance.set(r.maintenanceId, r);
      }
    }

    return NextResponse.json({
      status: rental.status,
      closed: ["RETURNED", "CANCELLED", "WITHDRAWN"].includes(rental.status),
      financialVisible: rentalFinancialVisible(rental.status),
      operationalVisible: operational,
      contracts: rentalDocs.filter(isContract).map(toDocumentDto),
      crlv: vehicleDocs
        .filter((d) => d.category?.slug === "crlv")
        .map(toDocumentDto),
      charges: finance.chargeRows.map((row) =>
        toPortalChargeDto(row, finance.docsByPayment),
      ),
      invoices: finance.authorizedInvoices.map((i) => ({
        id: i.id,
        number: i.number,
        value: i.value,
        serviceDescription: i.serviceDescription,
        effectiveDate: i.effectiveDate,
        pdfUrl: i.pdfUrl,
      })),
      documents: operational
        ? rentalDocs.filter((d) => !isContract(d)).map(toDocumentDto)
        : [],
      inspections: inspections.map((i) => ({
        id: i.id,
        type: i.type,
        performedBy: i.performedBy,
        /** The customer may delete only the ones they performed. */
        mine: i.performedByCustomerId === customer.id,
        mileage: i.mileage,
        createdAt: i.createdAt,
        photos: docsOf(inspectionDocs, i.id),
      })),
      maintenances: maintenances.map((m) => {
        const reimb = latestReimbByMaintenance.get(m.id);
        return {
          id: m.id,
          type: m.type,
          performedAt: m.performedAt,
          services: m.services,
          cost: m.cost,
          provider: m.provider,
          description: m.description,
          mine: m.performedByCustomerId === customer.id,
          documents: docsOf(maintenanceDocs, m.id),
          reimbursement: reimb ? { id: reimb.id, status: reimb.status, staffNote: reimb.staffNote } : null,
        };
      }),
      reimbursements: reimbursements.map((r) => ({
        id: r.id,
        amount: r.amount,
        reason: r.reason,
        status: r.status,
        staffNote: r.staffNote,
        pixOwnerName: r.pixOwnerName,
        maintenanceId: r.maintenanceId,
        createdAt: r.createdAt,
        reviewedAt: r.reviewedAt,
        documents: docsOf(reimbursementDocs, r.id),
      })),
    });
  },
);
