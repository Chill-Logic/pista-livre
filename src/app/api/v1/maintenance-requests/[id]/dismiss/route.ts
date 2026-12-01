import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { requestDto } from "../../request-dto";

export const OPTIONS = preflight;

/** POST /api/v1/maintenance-requests/:id/dismiss {note} → the request, DISMISSED (reason required). */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  await container.maintenanceRequests.dismiss(id, String(body.note ?? ""), staff.id);
  return NextResponse.json(await requestDto(id));
});
