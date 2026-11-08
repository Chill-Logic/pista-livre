import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { ownOpenRental } from "../../../../me-write";

export const OPTIONS = preflight;

/**
 * DELETE /api/v1/me/rentals/:id/inspections/:inspectionId → 204. Only an
 * inspection the customer did himself, on this rental (else 404, so ids can't
 * be probed). Closed rental → 409. Photos go with it.
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string; inspectionId: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id, inspectionId } = await params;
    await ownOpenRental(id, customer.id);
    const inspection = await container.inspections.getById(inspectionId).catch(() => null);
    if (
      !inspection ||
      inspection.rentalId !== id ||
      inspection.performedByCustomerId !== customer.id
    ) {
      throw new NotFoundError("Inspection", inspectionId);
    }
    await container.inspections.delete(inspectionId);
    return new Response(null, { status: 204 });
  },
);
