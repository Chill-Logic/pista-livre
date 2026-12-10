import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, requirePartnerStaff } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/partner-contracts/:id/vehicles {vehicleId, acquisitionValue?,
 * joinedAt (YYYY-MM-DD)} → 201 + contract. 409 when the motorcycle is in
 * another open contract.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const body = await readJsonBody<never>(req); // the service validates it (zod)
  await container.partners.addVehicle(id, body);
  const [dto] = await contractsDto([await container.partners.getContract(id)]);
  return NextResponse.json(dto, { status: 201 });
});
