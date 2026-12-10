import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, partnerDto, requirePartnerStaff } from "../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/partner-contracts/:id → {…contract, vehicles[…], partner}. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const contract = await container.partners.getContract(id);
  const [dto] = await contractsDto([contract]);
  return NextResponse.json({ ...dto, partner: partnerDto(await container.partners.getById(contract.partnerId)) });
});

/**
 * PATCH /api/v1/partner-contracts/:id {the POST fields + status (DRAFT|ACTIVE|
 * ENDED)} → contract. ACTIVE needs a motorcycle; ENDED needs endDate.
 */
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const body = await readJsonBody<never>(req); // the service validates it (zod)
  const contract = await container.partners.updateContract(id, body);
  // Other screens on this contract (another tab, the assistant's) follow.
  container.eventBus.publish({
    type: "partner_contract.updated",
    payload: { id: contract.id, partnerId: contract.partnerId, via: "editor" },
  });
  const [dto] = await contractsDto([contract]);
  return NextResponse.json(dto);
});

/** DELETE /api/v1/partner-contracts/:id → 204. Only a DRAFT (422 otherwise). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  await container.partners.deleteContract(id);
  return new Response(null, { status: 204 });
});
