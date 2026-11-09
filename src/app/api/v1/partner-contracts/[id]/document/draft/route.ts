import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/partner-contracts/:id/document/draft → {html, aiEnabled}. The
 * contract's base text (investment or management) merged with its data, for
 * the editor; the signature block stays out (the server adds it on render).
 * Nothing is saved.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const [html, aiEnabled] = await Promise.all([
    container.partnerDocuments.draft(id),
    container.contractAssistant.isEnabled(),
  ]);
  return NextResponse.json({ html, aiEnabled });
});
