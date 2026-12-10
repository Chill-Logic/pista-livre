import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { cnhDto } from "@/app/api/v1/contracts/contract-dto";

export const OPTIONS = preflight;

/** A calendar date or 422 on the field — "Valor inválido" from Zod says nothing. */
function date(v: unknown, field: string, message: string): Date {
  const s = typeof v === "string" ? v.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new ValidationError(message, { [field]: message });
  return new Date(s);
}

/**
 * PUT /api/v1/customers/:id/cnh {driverLicense, issuedAt, validUntil} → {ok,
 * number, issuedAt, validUntil}. Captured in the contract flow and reused
 * (only asked again when expired). 422 `fields.driverLicense|issuedAt|validUntil`.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const customer = await container.customers.updateCnh(id, {
      driverLicense: String(body.driverLicense ?? ""),
      driverLicenseIssuedAt: date(body.issuedAt, "issuedAt", "Informe a data de emissão da CNH"),
      driverLicenseValidUntil: date(body.validUntil, "validUntil", "Informe a validade da CNH"),
    });
    return NextResponse.json(cnhDto(customer));
  },
);
