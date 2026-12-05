import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { careHistory } from "@/lib/rentals/care-history";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/care-history → {rule, ruleLabel, oilIntervalKm, oil,
 * maintenances, requests}: the oil changes (km between them, gaps above the
 * interval flagged, km since the last one by the latest reading), the other
 * maintenances and the requests — oldest first.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await careHistory(await container.rentals.getById(id)));
});
