import { withSignatures } from "@/app/api/v1/document-dto";
import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { supplierDetail } from "../supplier-detail";
import { readSupplierBody } from "../supplier-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/suppliers/:id → the supplier + linked vehicles with the value FOR
 * EACH vehicle (the one that counts in the projection) + documents.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    return NextResponse.json(await withSignatures(await supplierDetail(id)));
  },
);

/** PUT /api/v1/suppliers/:id {name, scope, monthlyAmount, active} → detail. */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    await container.suppliers.update(id, readSupplierBody(body));
    return NextResponse.json(await withSignatures(await supplierDetail(id)));
  },
);

/**
 * DELETE /api/v1/suppliers/:id → 204. Vehicle links go with it (cascade);
 * a debt whose lender was this supplier keeps the lender's name (snapshot).
 * Its documents are removed too (the gestão leaves them orphaned).
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const docs = await container.documents.listByOwner("SUPPLIER", id);
    await container.suppliers.delete(id); // 404
    for (const doc of docs) await container.documents.delete(doc.id);
    return new Response(null, { status: 204 });
  },
);
