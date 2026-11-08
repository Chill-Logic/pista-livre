import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** DELETE /api/v1/me/wallet/:id → 204 (not yours → 404). Another key becomes default if this was it. */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    await container.wallet.remove(customer.id, id);
    return new Response(null, { status: 204 });
  },
);
