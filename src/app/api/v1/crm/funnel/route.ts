import { NextResponse } from "next/server";
import { lostReasonLabel } from "@/core/crm/lead.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/crm/funnel → { byStatus{<status>: n}, bySource[{source, total,
 * won}], lostReasons[{code, label, count}], discarded }. Sandbox leads never
 * count; leads discarded as invalid/duplicate are out of byStatus/bySource and
 * counted in `discarded`.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const funnel = await container.crm.funnel();
  return NextResponse.json({
    byStatus: funnel.byStatus,
    bySource: funnel.bySource,
    lostReasons: funnel.lostReasons.map((r) => ({
      ...r,
      label: lostReasonLabel(r.code),
    })),
    discarded: funnel.discarded,
  });
});
