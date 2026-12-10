import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/inspection-policy {fullEveryDays, kmEveryDays, kmEveryKm,
 * kmOnMaintenance} → the policy. The inspection cadence (singleton); core
 * validation → 422 with `fields`.
 */
export const PUT = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const p = await container.inspectionPolicy.update({
    fullEveryDays: Number(body.fullEveryDays),
    kmEveryDays: Number(body.kmEveryDays),
    kmEveryKm: Number(body.kmEveryKm),
    kmOnMaintenance: body.kmOnMaintenance === true,
  });
  return NextResponse.json({
    fullEveryDays: p.fullEveryDays,
    kmEveryDays: p.kmEveryDays,
    kmEveryKm: p.kmEveryKm,
    kmOnMaintenance: p.kmOnMaintenance,
  });
});
