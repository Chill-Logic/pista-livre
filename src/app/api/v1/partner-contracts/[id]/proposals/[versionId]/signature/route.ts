import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string; versionId: string }> };

/**
 * POST /api/v1/partner-contracts/:id/proposals/:versionId/signature
 * {acceptByCompany?} → 201 {signatureRequestId}. From the ACCEPTED version: a
 * signature request (draft) with its PDF (and the contract's other documents in
 * the same envelope) and the partner as signer; the Assinaturas screen
 * (/gestao/assinaturas/:id) adds the company's signers and sends to Clicksign.
 * `acceptByCompany: true` on a version still waiting for the partner records it
 * as accepted by the company (deal closed outside) and goes on the same way.
 * Once per version (409).
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requirePartnerStaff(req);
  const { id, versionId } = await params;
  const body = (await readJsonBody(req)) as { acceptByCompany?: unknown };
  const signatureRequestId =
    body.acceptByCompany === true
      ? await container.partnerProposals.acceptByCompanyAndSign(id, versionId, staff.id)
      : await container.partnerProposals.requestSignature(id, versionId, staff.id);
  return NextResponse.json({ signatureRequestId }, { status: 201 });
});
