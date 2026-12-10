import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toCustomerDetailDto } from "../../customer-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/customers/:id/asaas-link {asaasCustomerId} → customer detail.
 * Links our customer to the SAME person at Asaas (the `reconcilable` pairs of
 * GET /customers/asaas-directory). The Asaas customer must have the same CPF
 * (else 422) — a wrong link would bill someone else.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const asaasCustomerId = String(body.asaasCustomerId ?? "").trim();
    const customer = await container.customers.getById(id); // 404
    const { asaasCustomers } = await container.billing.getAsaasDirectory();
    const ref = asaasCustomers.find((c) => c.id === asaasCustomerId);
    const digits = (v: string) => v.replace(/\D/g, "");
    if (!ref || digits(ref.document) !== digits(customer.document)) {
      const m = "Cliente do Asaas não encontrado com o mesmo CPF";
      throw new ValidationError(m, { asaasCustomerId: m });
    }
    await container.customers.linkAsaasCustomer(id, asaasCustomerId);
    return NextResponse.json(toCustomerDetailDto(await container.customers.getById(id)));
  },
);
