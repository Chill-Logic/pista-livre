import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** PUT /api/v1/me/wallet/:id/default → 204 (not yours → 404). */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    await container.wallet.setDefault(customer.id, id);
    return new Response(null, { status: 204 });
  },
);
