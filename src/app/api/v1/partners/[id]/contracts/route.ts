import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { contractsDto, requirePartnerAdmin } from "../../partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/partners/:id/contracts {type (INVESTMENT|MANAGEMENT),
 * contributionType? (ASSETS|CASH), contributionAmount?, contributionDate?,
 * shareBase? (REVENUE|PROFIT), sharePercent?, adminFeePercent?, adminFeeFixed?,
 * payoutDay?, startDate, endDate?, notes?} → 201 + contract (a DRAFT: add the
 * motorcycles, then activate with PATCH status=ACTIVE). ADMIN only.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerAdmin(req);
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const contract = await container.partners.createContract(id, { ...body, status: "DRAFT" });
  const [dto] = await contractsDto([contract]);
  return NextResponse.json(dto, { status: 201 });
});
