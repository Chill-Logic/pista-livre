import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string; versionId: string }> };

/** POST /api/v1/partner-contracts/:id/proposals/:versionId/withdraw → 204. Takes back a pending proposal. */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, versionId } = await params;
  await container.partnerProposals.withdraw(id, versionId);
  return new Response(null, { status: 204 });
});
