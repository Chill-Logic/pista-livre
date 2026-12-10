import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, requirePartnerStaff } from "../../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string; linkId: string }> };

/**
 * PATCH /api/v1/partner-contracts/:id/vehicles/:linkId {acquisitionValue?,
 * joinedAt, leftAt?} → contract. `leftAt` = the motorcycle left the contract
 * (the partner keeps the history up to that day).
 */
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, linkId } = await params;
  const body = await readJsonBody<never>(req); // the service validates it (zod)
  await container.partners.updateVehicle(id, linkId, body);
  const [dto] = await contractsDto([await container.partners.getContract(id)]);
  return NextResponse.json(dto);
});

/** DELETE /api/v1/partner-contracts/:id/vehicles/:linkId → contract. Only on a DRAFT (a mistake). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, linkId } = await params;
  await container.partners.removeVehicle(id, linkId);
  const [dto] = await contractsDto([await container.partners.getContract(id)]);
  return NextResponse.json(dto);
});
