import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * DELETE /api/v1/invoices/:invoiceId → 204. CANCELS the NFS-e at Asaas (the
 * id is Asaas's). The status flips via read-through/webhook; Asaas refusing
 * (e.g. past the municipality's cancel window) → 502 with its message.
 */
export const DELETE = apiRoute<{ params: Promise<{ invoiceId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { invoiceId } = await params;
    await container.billing.cancelInvoice(invoiceId);
    return new Response(null, { status: 204 });
  },
);
