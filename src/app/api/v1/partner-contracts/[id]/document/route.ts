import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/partner-contracts/:id/document → {document{id, fileName, url, size, createdAt…} | null, generatedAt}. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const contract = await container.partners.getContract(id);
  const doc = contract.documentId ? await container.documents.findById(contract.documentId) : null;
  return NextResponse.json({ document: doc ? toDocumentDto(doc) : null, generatedAt: contract.documentGeneratedAt });
});

/**
 * POST /api/v1/partner-contracts/:id/document {html} → 201 {document, generatedAt}.
 * Freezes the edited text as a PDF (signature block rebuilt by the server)
 * attached to the contract; generating again keeps the old file and points to
 * the new one. Needs a motorcycle in the contract (422).
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const contract = await container.partnerDocuments.generate(id, String(body.html ?? ""));
  const doc = contract.documentId ? await container.documents.findById(contract.documentId) : null;
  return NextResponse.json(
    { document: doc ? toDocumentDto(doc) : null, generatedAt: contract.documentGeneratedAt },
    { status: 201 },
  );
});
