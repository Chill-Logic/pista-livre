import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { toDocumentDto, withSignatures } from "@/app/api/v1/document-dto";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, partnerDto, requirePartnerStaff } from "../partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/partners/:id → {…partner, documents[], contracts[…contract, vehicles[{id, vehicleId, plate, label, acquisitionValue, joinedAt, leftAt}]]}. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const [partner, contracts, documents] = await Promise.all([
    container.partners.getById(id),
    container.partners.listContracts(id),
    container.documents.listByOwner("PARTNER", id),
  ]);
  return NextResponse.json(
    await withSignatures({
      ...partnerDto(partner),
      documents: documents.map(toDocumentDto),
      contracts: await contractsDto(contracts),
    }),
  );
});

/** PATCH /api/v1/partners/:id {the same fields as POST} → partner. */
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const body = await readJsonBody<never>(req); // the service validates it (zod)
  return NextResponse.json(partnerDto(await container.partners.update(id, body)));
});

/** DELETE /api/v1/partners/:id → 204. Only without contracts (422). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  await container.partners.delete(id); // 422 with contracts: the papers stay
  for (const doc of await container.documents.listByOwner("PARTNER", id)) {
    await container.documents.delete(doc.id);
  }
  return new Response(null, { status: 204 });
});
