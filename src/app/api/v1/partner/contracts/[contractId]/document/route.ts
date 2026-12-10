import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { partnerScope } from "../../../partner-portal";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ contractId: string }> };

/**
 * GET /api/v1/partner/contracts/:contractId/document → the contract's PDF
 * (the latest generated). Only the partner's own non-draft contract; 404
 * otherwise (or when there's no PDF yet).
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { contractId } = await params;
  const { contracts } = await partnerScope(session.id, session.preview);
  const contract = contracts.find((c) => c.id === contractId);
  if (!contract?.documentId) throw new NotFoundError("PartnerContract", contractId);
  const doc = await container.documents.findById(contract.documentId);
  const bytes = doc ? await container.documents.readFile(doc.storageKey) : null;
  if (!doc || !bytes) throw new NotFoundError("Document", contract.documentId);
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${encodeURIComponent(doc.filename)}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
