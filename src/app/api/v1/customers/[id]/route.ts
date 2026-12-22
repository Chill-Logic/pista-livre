import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { toDocumentDto, withSignatures } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toRentalListDto } from "../../rentals/rental-dto";
import { toCustomerDetailDto } from "../customer-dto";
import { customerSafety } from "@/infra/crm/suspicion-sweep";
import { readCustomerBody, syncCustomerToAsaas } from "../customer-write";

export const OPTIONS = preflight;

/** GET /api/v1/customers/:id → record + rentals + documents. */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const customer = await container.customers.getById(id); // 404 if missing

    const [rentals, documents, safety] = await Promise.all([
      container.rentals.listByCustomer(id),
      container.documents.listByOwner("CUSTOMER", id),
      customerSafety(id),
    ]);

    return NextResponse.json(await withSignatures({
      ...toCustomerDetailDto(customer),
      rentals: rentals.map(toRentalListDto),
      documents: documents.map(toDocumentDto),
      /** Suspect mark, quarantined files (hidden) and portal access. */
      safety,
    }));
  },
);

/**
 * PUT /api/v1/customers/:id (same body as POST, replaces) →
 * `{ customer, asaas }`. Keeps the linked Asaas customer in sync, best-effort.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    await container.customers.update(id, readCustomerBody(body)); // 404/422/409
    const asaas = await syncCustomerToAsaas(id);
    const customer = await container.customers.getById(id);
    return NextResponse.json({ customer: toCustomerDetailDto(customer), asaas });
  },
);

/**
 * DELETE /api/v1/customers/:id → 204. Customer with rentals → 409 (FK). The row
 * goes first and the documents after (they're polymorphic, no FK): a refused
 * delete loses nothing — the gestão deletes the files first. Asaas is untouched.
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const docs = await container.documents.listByOwner("CUSTOMER", id);
    await container.customers.delete(id); // 404 / 409
    for (const doc of docs) await container.documents.delete(doc.id);
    await container.notes.deleteAllOf("CUSTOMER", id);
    return new Response(null, { status: 204 });
  },
);
