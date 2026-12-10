import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, requirePartnerStaff } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * PUT /api/v1/partner-contracts/:id/calculator {count, rate, period
 * (DAILY|WEEKLY|MONTHLY), occupancy, costs{maintenance, insurance, tracker,
 * taxes (per year), fines}} → contract. The calculator's scenario of the
 * contract ("Quanto o parceiro recebe?"), shared by the screen and the
 * assistant. A working note, not a term: saved in any situation and never in
 * a proposal. `null` body clears it.
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const body = await readJsonBody(req);
  const contract = await container.partners.setCalculatorScenario(id, body);
  container.eventBus.publish({
    type: "partner_contract.updated",
    payload: { id: contract.id, partnerId: contract.partnerId, via: "editor" },
  });
  const [dto] = await contractsDto([contract]);
  return NextResponse.json(dto);
});
