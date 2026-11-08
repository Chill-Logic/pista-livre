import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** PUT /api/v1/customers/:id/wallet/:methodId/default → 204 (not his → 404). */
export const PUT = apiRoute<{ params: Promise<{ id: string; methodId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id, methodId } = await params;
    await container.wallet.setDefault(id, methodId);
    return new Response(null, { status: 204 });
  },
);
