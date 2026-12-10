import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { ownContract } from "../../../../partner-contract-guard";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ contractId: string; expenseId: string; documentId: string }> };

/** GET …/partner/contracts/:contractId/expenses/:expenseId/documents/:documentId — an expense receipt (file). */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { contractId, expenseId, documentId } = await params;
  await ownContract(session, contractId);
  const expense = await prisma.partnerContractExpense.findFirst({ where: { id: expenseId, contractId }, select: { id: true } });
  const doc = expense ? await container.documents.findById(documentId) : null;
  if (!doc || doc.ownerType !== "PARTNER_EXPENSE" || doc.ownerId !== expenseId) throw new NotFoundError("Document", documentId);
  const bytes = await container.documents.readFile(doc.storageKey);
  if (!bytes) throw new NotFoundError("Document", documentId);
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": doc.contentType,
      "Content-Disposition": `inline; filename="${encodeURIComponent(doc.filename)}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
