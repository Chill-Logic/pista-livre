import { withSignatures } from "@/app/api/v1/document-dto";
import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { maintenanceDetail } from "../maintenance-detail";
import { readMaintenanceBody } from "../maintenance-write";

export const OPTIONS = preflight;

/** GET /api/v1/maintenances/:id → the record + vehicle/rental refs + attachments. */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    return NextResponse.json(await withSignatures(await maintenanceDetail(id)));
  },
);

/**
 * PUT /api/v1/maintenances/:id {type, performedAt, services[], serviceDetails?,
 * mileage?, cost?, provider?, description?} → detail. Never moves it to another
 * vehicle/rental nor changes who registered it (like the gestão).
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    await container.maintenances.update(id, readMaintenanceBody(body) as never);
    return NextResponse.json(await withSignatures(await maintenanceDetail(id)));
  },
);

/**
 * DELETE /api/v1/maintenances/:id → 204 (+ attachments). A reimbursement
 * request that came from it keeps existing (loses the link).
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const docs = await container.documents.listByOwner("MAINTENANCE", id);
    await container.maintenances.delete(id); // 404
    for (const doc of docs) await container.documents.delete(doc.id);
    return new Response(null, { status: 204 });
  },
);
