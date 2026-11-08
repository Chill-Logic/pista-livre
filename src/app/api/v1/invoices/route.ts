import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { customerAndRental } from "@/app/api/v1/charges/charge-owner";
import { money, readJson } from "@/app/api/v1/charges/charge-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/invoices {customerId, rentalId?, value, description} → 201 NF.
 * IK. The Financeiro's standalone NF: customer required, rental optional (must
 * be his; ties it via externalReference). Issue date = today.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return idempotent(req, staff.id, async () => {
    const body = await readJson(req);
    const { customerId, rental } = await customerAndRental(body);
    const value = money(body.value, "value");
    const description = String(body.description ?? "").trim();
    if (!description) {
      const m = "Informe a descrição do serviço";
      throw new ValidationError(m, { description: m });
    }
    const effectiveDate = new Date().toISOString().slice(0, 10);
    const inv = await container.billing.issueInvoice({
      customerId,
      rentalId: rental?.id ?? null,
      serviceDescription: description,
      value,
      effectiveDate,
    });
    return NextResponse.json(
      {
        id: inv.externalId,
        status: inv.status,
        number: null,
        value,
        serviceDescription: description,
        effectiveDate,
        pdfUrl: inv.pdfUrl,
        rentalId: rental?.id ?? null,
      },
      { status: 201 },
    );
  }, apiErrorResponse);
});
