import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { approveReimbursement, parseApproveLink } from "@/lib/reimbursements/approve";
import type { PaidCommand } from "@/core/reimbursements/reimbursement.service";
import { ValidationError } from "@/core/shared/errors";

export const OPTIONS = preflight;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `paid` of the body: null when absent; a bad date is a field error. */
function parsePaidBody(value: unknown): PaidCommand | null {
  if (value == null) return null;
  const v = value as Record<string, unknown>;
  const paidAt = typeof v.paidAt === "string" ? v.paidAt.trim() : "";
  if (!ISO_DATE.test(paidAt)) {
    throw new ValidationError("Dados inválidos", { paidAt: "Informe a data do pagamento" });
  }
  return {
    paidAt: new Date(paidAt), // midnight UTC: calendar date
    paidAmount: typeof v.paidAmount === "string" ? Number(v.paidAmount) : (v.paidAmount as number),
    note: typeof v.note === "string" ? v.note : null,
  };
}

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
 * `paid` (optional) {paidAt YYYY-MM-DD, paidAmount, note?}: "Já paguei por
 * fora" — approved AND recorded as paid in the same write (status PAID); a bad
 * value is 422 before anything is written. PENDING only (else 422).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const link = parseApproveLink(body.link);
  const maintenanceRequestId =
    typeof body.maintenanceRequestId === "string" && body.maintenanceRequestId ? body.maintenanceRequestId : null;
  const paid = parsePaidBody(body.paid);
  const { request: r, createdMaintenanceId, copiedFiles } = await approveReimbursement(
    id,
    staff.id,
    link,
    maintenanceRequestId,
    paid,
  );
  return NextResponse.json({
    id: r.id,
    status: r.status,
    paidAt: r.paidAt,
    paidAmount: r.paidAmount,
    maintenanceId: r.maintenanceId,
    notMaintenanceReason: r.notMaintenanceReason,
    approvedAt: r.approvedAt,
    createdMaintenanceId,
    copiedFiles,
  });
});
