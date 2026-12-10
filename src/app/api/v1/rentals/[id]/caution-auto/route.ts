import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toRentalDetailDto } from "../../rental-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/caution-auto {enabled} → the rental. Caução on
 * automatic: the hourly job emits the parcels not charged yet that are due in
 * the next 3 days (from the signature on, while the rental is not over),
 * numbered like the button ("CAUÇÃO — PARCELA 2/4"), through the rental's
 * channel. Overdue and never charged stays with the team. No caução → 422.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    if (typeof body.enabled !== "boolean") {
      throw new ValidationError("Dados inválidos", { enabled: "Informe se liga ou desliga" });
    }
    const rental = await container.rentals.setCautionAutoBilling(id, body.enabled);
    return NextResponse.json(toRentalDetailDto(rental));
  },
);
