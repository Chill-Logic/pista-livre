import {
  DOCUMENT_OWNER_TYPES,
  type DocumentOwnerType,
} from "@/core/documents/document.entity";
import { ConflictError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";

export function parseOwnerType(value: unknown): DocumentOwnerType {
  const v = String(value ?? "");
  if (!(DOCUMENT_OWNER_TYPES as readonly string[]).includes(v)) {
    throw new ValidationError("Dados inválidos", { ownerType: "Tipo de dono inválido" });
  }
  return v as DocumentOwnerType;
}

// Exhaustive: a new owner type doesn't compile until it says where its row lives.
const OWNER_EXISTS: Record<DocumentOwnerType, (id: string) => Promise<unknown>> = {
  VEHICLE: (id) => prisma.vehicle.findUnique({ where: { id }, select: { id: true } }),
  CUSTOMER: (id) => prisma.customer.findUnique({ where: { id }, select: { id: true } }),
  RENTAL: (id) => prisma.rental.findUnique({ where: { id }, select: { id: true } }),
  INSPECTION: (id) => prisma.inspection.findUnique({ where: { id }, select: { id: true } }),
  MAINTENANCE: (id) => prisma.maintenance.findUnique({ where: { id }, select: { id: true } }),
  SUPPLIER: (id) => prisma.supplier.findUnique({ where: { id }, select: { id: true } }),
  COMPANY: (id) => prisma.company.findUnique({ where: { id }, select: { id: true } }),
  LEAD: (id) => prisma.lead.findUnique({ where: { id }, select: { id: true } }),
  LEAD_ACTIVITY: (id) => prisma.leadActivity.findUnique({ where: { id }, select: { id: true } }),
  PROPOSAL: (id) => prisma.proposal.findUnique({ where: { id }, select: { id: true } }),
  REIMBURSEMENT: (id) =>
    prisma.reimbursementRequest.findUnique({ where: { id }, select: { id: true } }),
  PAYMENT: (id) => prisma.payment.findUnique({ where: { id }, select: { id: true } }),
  DEBT: (id) => prisma.debt.findUnique({ where: { id }, select: { id: true } }),
  DEBT_PAYMENT: (id) => prisma.debtPayment.findUnique({ where: { id }, select: { id: true } }),
  CUSTOMER_DEBT: (id) => prisma.customerDebt.findUnique({ where: { id }, select: { id: true } }),
  EXPENSE: (id) => prisma.expense.findUnique({ where: { id }, select: { id: true } }),
};

/** The gestão doesn't check; an attachment to nothing would be an orphan file. */
export async function assertOwnerExists(
  ownerType: DocumentOwnerType,
  ownerId: string,
): Promise<void> {
  if (!ownerId || !(await OWNER_EXISTS[ownerType](ownerId))) {
    throw new ValidationError("Dados inválidos", { ownerId: "Dono do documento não encontrado" });
  }
}

/**
 * A document under a signature request can't be deleted nor have its bytes
 * replaced: the request's FK cascades, and swapped bytes would silently differ
 * from what was signed. Rename/re-categorise stay allowed.
 */
export async function assertNotInSignature(documentIds: string[]): Promise<void> {
  const requests = await container.signatureRequests.byDocumentIds(documentIds);
  if (!requests.length) return;
  throw new ConflictError(
    requests.length === 1
      ? "Este documento tem um pedido de assinatura. Exclua o pedido antes."
      : `${requests.length} dos documentos têm pedido de assinatura. Exclua os pedidos antes.`,
  );
}

/** A non-empty uploaded file from a multipart field, or null. */
export function fileFrom(value: FormDataEntryValue | null): File | null {
  return value instanceof File && value.size > 0 ? value : null;
}
