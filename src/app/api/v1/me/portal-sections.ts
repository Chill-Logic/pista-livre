import {
  type Rental,
  allowsReimbursement,
  rentalFinancialVisible,
  rentalOperationalVisible,
} from "@/core/rentals/rental.entity";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { loadCustomerFinance } from "@/lib/customer-finance";
import { OIL_CHANGE_INTERVAL_KM, oilSummary } from "@/core/rentals/care-history";
import { toPortalChargeDto } from "./me-dto";

function isContractCategory(slug: string | undefined): boolean {
  return slug === "contrato" || (slug?.startsWith("contrato-") ?? false);
}

/**
 * Everything the portal's rental page shows, with the SAME progressive
 * disclosure (rental.entity) — the body of GET /me/rentals/:id/sections and of
 * the staff's "ver como cliente" (GET /rentals/:id/customer-view):
 * - contracts: always; CRLV: only while ACTIVE (the renter has the vehicle);
 * - charges: always (any charge on the rental can be seen/paid);
 * - invoices: AUTHORIZED only, from "Aguardando caução" on (`financialVisible`);
 * - reimbursements/inspections/maintenances/documents: from "Ativa" on
 *   (`operationalVisible`) — empty arrays before that;
 * - personalDocuments: the customer's own documents ("Meus documentos").
 * - maintenanceRule CUSTOMER_OIL (05/12/2026): `oil` = his oil changes with the
 *   km between them; new refunds only with `allowsReimbursement` (28/12/2026).
 *   Requests made before the rule changed still come (he follows the payment).
 */
export async function portalSections(rental: Rental) {
  const id = rental.id;
  const customer = { id: rental.customer.id };
  const operational = rentalOperationalVisible(rental.status);
  const customerOil = rental.maintenanceRule === "CUSTOMER_OIL";

  const [rentalDocs, contracts, vehicleDocs, finance, personalDocs] = await Promise.all([
    container.documents.listByOwner("RENTAL", id),
    container.contracts.listByRental(id),
    rental.status === "ACTIVE"
      ? container.documents.listByOwner("VEHICLE", rental.vehicle.id)
      : Promise.resolve([]),
    loadCustomerFinance(customer.id, [rental], { rentalId: id }),
    container.documents.listByOwner("CUSTOMER", customer.id),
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
  const oil = customerOil && operational ? oilSummary(maintenances, inspections.map((i) => ({ mileage: i.mileage, at: i.createdAt }))) : null;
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

  return {
    status: rental.status,
    maintenanceRule: rental.maintenanceRule,
    allowsReimbursement: allowsReimbursement(rental),
    oilIntervalKm: OIL_CHANGE_INTERVAL_KM,
    /** CUSTOMER_OIL only: his oil changes (oldest first) and the km since the last one. */
    oil: oil
      ? {
          changes: oil.changes.map((c) => ({
            ...c,
            documents: docsOf(maintenanceDocs, c.id),
          })),
          lastKnownMileage: oil.lastKnownMileage,
          kmSinceLastChange: oil.kmSinceLastChange,
          overdue: oil.overdue,
        }
      : null,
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
    personalDocuments: personalDocs.map(toDocumentDto),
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
  };
}
