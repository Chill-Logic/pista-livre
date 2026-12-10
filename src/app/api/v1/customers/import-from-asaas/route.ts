import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toCustomerDetailDto } from "../customer-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/customers/import-from-asaas {asaasCustomerId} → 201 customer
 * detail. Imports an "Só no Asaas" customer into our base, already linked. The
 * name/CPF/e-mail/phone come from ASAAS (read on the server, never from the
 * body). A stub: the rest of the record is filled by PUT /customers/:id (the
 * gestão sends the operator straight to edit). Not in the `asaasOnly` list →
 * 422; CPF already here → 409.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const asaasCustomerId = String(body.asaasCustomerId ?? "").trim();
  const { asaasOnly } = await container.billing.getAsaasDirectory();
  const ref = asaasOnly.find((c) => c.id === asaasCustomerId);
  if (!ref) {
    const m = "Cliente não encontrado entre os que estão só no Asaas";
    throw new ValidationError(m, { asaasCustomerId: m });
  }
  const customer = await container.customers.importFromAsaas({
    name: ref.name,
    document: ref.document,
    email: ref.email,
    phone: ref.phone,
    asaasCustomerId: ref.id,
  });
  return NextResponse.json(toCustomerDetailDto(customer), { status: 201 });
});
