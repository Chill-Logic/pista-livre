import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** DELETE /api/v1/customers/:id/wallet/:methodId → 204 (not his → 404; another key becomes default). */
export const DELETE = apiRoute<{ params: Promise<{ id: string; methodId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id, methodId } = await params;
    await container.wallet.remove(id, methodId);
    return new Response(null, { status: 204 });
  },
);
