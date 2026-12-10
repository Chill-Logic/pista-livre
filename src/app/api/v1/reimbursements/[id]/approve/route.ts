import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { approveReimbursement, parseApproveLink } from "@/lib/reimbursements/approve";

export const OPTIONS = preflight;

/**
 * POST /api/v1/reimbursements/:id/approve {link} → {id, status, maintenanceId,
 * notMaintenanceReason, approvedAt, createdMaintenanceId, copiedFiles}.
 * Approving moves NO money (the pix goes by hand; then POST /:id/paid). The
 * link is required — one of:
 *   {mode: "EXISTING", maintenanceId}
 *   {mode: "NEW", maintenance: {vehicleId? (only without rental), type,
 *     performedAt YYYY-MM-DD, services[], serviceDetails?, mileage?, cost?,
 *     provider?, description?}} — the request's files are copied into it
 *   {mode: "NONE", reason} — "Não é manutenção"
 * `maintenanceRequestId` (optional): the OPEN maintenance request the customer
 * paid for — it closes with the approved maintenance (not with "NONE").
 * PENDING only (else 422).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const link = parseApproveLink(body.link);
  const maintenanceRequestId =
    typeof body.maintenanceRequestId === "string" && body.maintenanceRequestId ? body.maintenanceRequestId : null;
  const { request: r, createdMaintenanceId, copiedFiles } = await approveReimbursement(
    id,
    staff.id,
    link,
    maintenanceRequestId,
  );
  return NextResponse.json({
    id: r.id,
    status: r.status,
    maintenanceId: r.maintenanceId,
    notMaintenanceReason: r.notMaintenanceReason,
    approvedAt: r.approvedAt,
    createdMaintenanceId,
    copiedFiles,
  });
});
