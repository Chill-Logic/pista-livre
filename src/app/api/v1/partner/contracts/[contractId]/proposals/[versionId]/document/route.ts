import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ contractId: string; versionId: string }> };

/**
 * GET /api/v1/partner/contracts/:contractId/proposals/:versionId/document[?anexo=<kind>]
 * → the PDF of that version, or of one of its other documents (e.g.
 * `?anexo=CONTRIBUTION_TERM`, the contribution term). Own contract only; 404 otherwise.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { contractId, versionId } = await params;
  const contract = await container.partners.getContract(contractId).catch(() => null);
  if (!contract || contract.partnerId !== session.id) throw new NotFoundError("PartnerContract", contractId);
  const version = (await container.partnerProposals.list(contractId)).find((v) => v.id === versionId);
  if (!version || version.status === "WITHDRAWN") throw new NotFoundError("PartnerContractVersion", versionId);
  // ?anexo=<position> (0, 1… as listed) or, older links, ?anexo=<kind>.
  const anexo = new URL(req.url).searchParams.get("anexo");
  const documentId = !anexo
    ? version.documentId
    : /^\d+$/.test(anexo)
      ? version.attachments[Number(anexo)]?.documentId
      : version.attachments.find((a) => a.kind === anexo)?.documentId;
  if (!documentId) throw new NotFoundError("Document", anexo ?? versionId);
  const doc = await container.documents.findById(documentId);
  const bytes = doc ? await container.documents.readFile(doc.storageKey) : null;
  if (!doc || !bytes) throw new NotFoundError("Document", documentId);
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${encodeURIComponent(doc.filename)}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
