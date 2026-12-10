import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { linkRequestToMaintenance } from "@/lib/maintenance-requests/link";
import { requestDto } from "../../request-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/maintenance-requests/:id/maintenance {maintenanceId} → the
 * request, DONE. "Virou manutenção" with one that already exists (same
 * vehicle). The first time, the km (if the maintenance has none) and the
 * photos are copied into it. A NEW maintenance is POST /maintenances with
 * `maintenanceRequestId`.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const maintenanceId = typeof body.maintenanceId === "string" ? body.maintenanceId.trim() : "";
  if (!maintenanceId) {
    throw new ValidationError("Escolha a manutenção", { maintenanceId: "Escolha a manutenção" });
  }
  const { copiedFiles } = await linkRequestToMaintenance(id, maintenanceId, staff.id);
  return NextResponse.json({ ...(await requestDto(id)), copiedFiles });
});
