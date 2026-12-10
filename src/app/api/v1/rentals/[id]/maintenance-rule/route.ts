import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { MAINTENANCE_RULES, type MaintenanceRule } from "@/core/rentals/rental.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toRentalDetailDto } from "../../rental-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/maintenance-rule {rule: COMPANY | CUSTOMER_OIL} →
 * the rental. CUSTOMER_OIL (05/12/2026): the customer pays the oil changes and
 * corrective work, so his portal hides the refunds and shows "Trocas de óleo".
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const rule = String(body.rule ?? "");
    if (!(MAINTENANCE_RULES as readonly string[]).includes(rule)) {
      throw new ValidationError("Dados inválidos", { rule: "Escolha uma das regras" });
    }
    const rental = await container.rentals.setMaintenanceRule(id, rule as MaintenanceRule);
    return NextResponse.json(toRentalDetailDto(rental));
  },
);
