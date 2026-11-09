import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, requirePartnerAdmin } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/partner-contracts/:id/vehicles {vehicleId, acquisitionValue?,
 * joinedAt (YYYY-MM-DD)} → 201 + contract. 409 when the motorcycle is in
 * another open contract. ADMIN only.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerAdmin(req);
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  await container.partners.addVehicle(id, body);
  const [dto] = await contractsDto([await container.partners.getContract(id)]);
  return NextResponse.json(dto, { status: 201 });
});
