import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { requestDto } from "../request-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/maintenance-requests/:id → the request + its files. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await requestDto(id));
});

/**
 * DELETE /api/v1/maintenance-requests/:id → 204 (+ its files). Only a request
 * still open (registered by mistake); a resolved one stays as history.
 */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const docs = await container.documents.listByOwner("MAINTENANCE_REQUEST", id);
  await container.maintenanceRequests.delete(id); // 404 / 422 if resolved
  for (const doc of docs) await container.documents.delete(doc.id);
  return new Response(null, { status: 204 });
});
