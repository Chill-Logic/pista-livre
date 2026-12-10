import { withSignatures } from "@/app/api/v1/document-dto";
import { readJsonBody } from "@/lib/read-json-body";
import { NextResponse } from "next/server";
import { ConflictError, ValidationError } from "@/core/shared/errors";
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

/**
 * PUT /api/v1/suppliers/:id {name, scope, monthlyAmount, active, billing?,
 * dueDay?, startsOn?, endsOn?, currency?, paymentMethod?, paymentCardId?} →
 * detail. A field left out keeps its value.
 * The scope can't change once the cost has records (422 `fields.scope`): the
 * months already recorded would stop matching.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const current = await container.suppliers.getById(id); // 404
    if (body.scope !== current.scope && (await container.expenses.countBySupplier(id)) > 0) {
      throw new ValidationError("Dados inválidos", {
        scope: "Este custo já tem meses lançados: o escopo não muda mais",
      });
    }
    await container.suppliers.update(id, readSupplierBody(body, current));
    return NextResponse.json(await withSignatures(await supplierDetail(id)));
  },
);

/**
 * DELETE /api/v1/suppliers/:id → 204; 409 when it has months recorded (the
 * history would go with it — inactivate it or set "vale até" instead). Vehicle links go with it (cascade);
 * a debt whose lender was this supplier keeps the lender's name (snapshot).
 * Its documents are removed too (the gestão leaves them orphaned).
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.suppliers.getById(id); // 404
    if ((await container.expenses.countBySupplier(id)) > 0) {
      throw new ConflictError(
        "Este custo tem meses lançados. Para ele parar de aparecer, inative ou defina até quando vale.",
      );
    }
    const docs = await container.documents.listByOwner("SUPPLIER", id);
    await container.suppliers.delete(id);
    for (const doc of docs) await container.documents.delete(doc.id);
    return new Response(null, { status: 204 });
  },
);
