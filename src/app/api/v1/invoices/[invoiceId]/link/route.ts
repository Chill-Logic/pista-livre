import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readJson } from "@/app/api/v1/charges/charge-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/invoices/:invoiceId/link {rentalId} → 204. Ties a loose NF (no
 * externalReference) to a rental at Asaas. Asaas only accepts it on some
 * statuses — refusing → 502 with its message.
 */
export const POST = apiRoute<{ params: Promise<{ invoiceId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { invoiceId } = await params;
    const body = await readJson(req);
    const rentalId = String(body.rentalId ?? "").trim();
    if (!rentalId) {
      throw new ValidationError("Selecione uma locação", { rentalId: "Selecione uma locação" });
    }
    await container.rentals.getById(rentalId).catch(() => {
      throw new ValidationError("Dados inválidos", { rentalId: "Locação não encontrada" });
    });
    await container.billing.linkInvoiceToRental(invoiceId, rentalId);
    return new Response(null, { status: 204 });
  },
);
