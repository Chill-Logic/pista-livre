import { NextResponse } from "next/server";
import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { maintenanceCandidates } from "@/lib/reimbursements/approve";

export const OPTIONS = preflight;

/**
 * GET /api/v1/reimbursements/:id/maintenance-candidates → {vehicle: {id, plate}
 * | null, candidates: [{id, performedAt, type, services, cost, provider,
 * description, mileage, rentalCode, match: "exact"|"close"|null}]}. The
 * maintenances of the request's vehicle (its rental's) within 45 days of the
 * request, without another live request — most likely first.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const request = await container.reimbursements.getById(id);
  if (!request) throw new NotFoundError("Solicitação de reembolso", id);
  return NextResponse.json(await maintenanceCandidates(request));
});
