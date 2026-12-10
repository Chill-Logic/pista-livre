import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { canTransition, RENTAL_STATUSES } from "@/core/rentals/rental.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { rentalStatusLabel } from "@/lib/labels";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toRentalDetailDto } from "../../rental-dto";

export const OPTIONS = preflight;

/**
 * PATCH /api/v1/rentals/:id/status {status} → the rental. Domain transitions
 * only (illegal → 422). SYSTEM rentals move the vehicle: ACTIVE → RENTED;
 * RETURNED/CANCELLED/WITHDRAWN → AVAILABLE. MANUAL (retroactive) never touches it.
 * ACTIVE also activates the customer.
 */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const current = await container.rentals.getById(id); // 404
    const next = body.status as (typeof RENTAL_STATUSES)[number];
    // The core says it with the codes; the SPA shows it as is, so in PT here.
    if (RENTAL_STATUSES.includes(next) && !canTransition(current.status, next)) {
      const message = `Não é possível passar de "${rentalStatusLabel(current.status)}" para "${rentalStatusLabel(next)}"`;
      throw new ValidationError(message, { status: message });
    }
    const rental = await container.rentals.changeStatus(id, { status: next });
    return NextResponse.json(toRentalDetailDto(rental));
  },
);
