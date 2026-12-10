import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { ownContract } from "../../../../partner-contract-guard";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ contractId: string; paymentId: string; documentId: string }> };

/** GET …/partner/contracts/:contractId/payouts/:paymentId/documents/:documentId — a payout receipt (file). */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { contractId, paymentId, documentId } = await params;
  await ownContract(session, contractId);
  const payment = await prisma.partnerPayoutPayment.findFirst({ where: { id: paymentId, contractId }, select: { id: true } });
  const doc = payment ? await container.documents.findById(documentId) : null;
  if (!doc || doc.ownerType !== "PARTNER_PAYOUT_PAYMENT" || doc.ownerId !== paymentId) throw new NotFoundError("Document", documentId);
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
