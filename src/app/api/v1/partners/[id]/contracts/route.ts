import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, requirePartnerStaff } from "../../partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/partners/:id/contracts {type (INVESTMENT|MANAGEMENT),
 * contributionType? (ASSETS|CASH), contributionAmount?, contributionDate?,
 * shareBase? (REVENUE|PROFIT), sharePercent?, adminFeePercent?, adminFeeFixed?,
 * payoutMode? (SHARE|FIXED — management: fixed payout per vehicle), fixedPayout?,
 * maintenanceFeePercent?,
 * payoutDay?, startDate, endDate?, notes?} → 201 + contract (a DRAFT: add the
 * motorcycles, then activate with PATCH status=ACTIVE).
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const body = await readJsonBody(req); // the service validates it (zod)
  const contract = await container.partners.createContract(id, { ...body, status: "DRAFT" } as never);
  const [dto] = await contractsDto([contract]);
  return NextResponse.json(dto, { status: 201 });
});
