import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, partnerDto, requirePartnerAdmin } from "../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/partner-contracts/:id → {…contract, vehicles[…], partner}. ADMIN only. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerAdmin(req);
  const { id } = await params;
  const contract = await container.partners.getContract(id);
  const [dto] = await contractsDto([contract]);
  return NextResponse.json({ ...dto, partner: partnerDto(await container.partners.getById(contract.partnerId)) });
});

/**
 * PATCH /api/v1/partner-contracts/:id {the POST fields + status (DRAFT|ACTIVE|
 * ENDED)} → contract. ACTIVE needs a motorcycle; ENDED needs endDate. ADMIN only.
 */
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerAdmin(req);
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const [dto] = await contractsDto([await container.partners.updateContract(id, body)]);
  return NextResponse.json(dto);
});

/** DELETE /api/v1/partner-contracts/:id → 204. Only a DRAFT (422 otherwise). ADMIN only. */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerAdmin(req);
  const { id } = await params;
  await container.partners.deleteContract(id);
  return new Response(null, { status: 204 });
});
