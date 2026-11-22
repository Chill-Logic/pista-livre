import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string; instrumentId: string }> };

/**
 * DELETE /api/v1/partner-contracts/:id/instruments/:instrumentId → 204.
 * Takes the document out of the contract (its text goes with it; PDFs already
 * generated stay in the contract's documents). Only while it can be worked on.
 */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, instrumentId } = await params;
  await container.partnerProposals.removeInstrument(id, instrumentId);
  const contract = await container.partners.getContract(id);
  container.eventBus.publish({
    type: "partner_contract.updated",
    payload: { id: contract.id, partnerId: contract.partnerId, via: "editor" },
  });
  return new NextResponse(null, { status: 204 });
});
