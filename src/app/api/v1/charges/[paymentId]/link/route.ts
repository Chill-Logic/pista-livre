import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readJson } from "../../charge-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/charges/:chargeId/link {rentalId} → 204. HERE the id is the
 * ASAAS charge id (`pay_…`, as GET /customers/:id lists the charges
 * created outside the system): sets its externalReference to the rental, in
 * any status. Our copy comes with the next POST /finance/sync.
 */
export const POST = apiRoute<{ params: Promise<{ paymentId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { paymentId: chargeId } = await params;
    const body = await readJson(req);
    const rentalId = String(body.rentalId ?? "").trim();
    if (!rentalId) {
      throw new ValidationError("Selecione uma locação", { rentalId: "Selecione uma locação" });
    }
    await container.rentals.getById(rentalId).catch(() => {
      throw new ValidationError("Dados inválidos", { rentalId: "Locação não encontrada" });
    });
    await container.billing.linkChargeToRental(chargeId, rentalId);
    return new Response(null, { status: 204 });
  },
);
