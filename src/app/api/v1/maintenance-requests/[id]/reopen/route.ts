import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { requestDto } from "../../request-dto";

export const OPTIONS = preflight;

/** POST /api/v1/maintenance-requests/:id/reopen → back to OPEN (a dismissed request). */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.maintenanceRequests.reopen(id);
  return NextResponse.json(await requestDto(id));
});
