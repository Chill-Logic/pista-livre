import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, partnerDto, requirePartnerAdmin } from "../partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/partners/:id → {…partner, contracts[…contract, vehicles[{id, vehicleId, plate, label, acquisitionValue, joinedAt, leftAt}]]}. ADMIN only. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerAdmin(req);
  const { id } = await params;
  const [partner, contracts] = await Promise.all([
    container.partners.getById(id),
    container.partners.listContracts(id),
  ]);
  return NextResponse.json({ ...partnerDto(partner), contracts: await contractsDto(contracts) });
});

/** PATCH /api/v1/partners/:id {the same fields as POST} → partner. ADMIN only. */
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerAdmin(req);
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  return NextResponse.json(partnerDto(await container.partners.update(id, body)));
});

/** DELETE /api/v1/partners/:id → 204. Only without contracts (422). ADMIN only. */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerAdmin(req);
  const { id } = await params;
  await container.partners.delete(id);
  return new Response(null, { status: 204 });
});
