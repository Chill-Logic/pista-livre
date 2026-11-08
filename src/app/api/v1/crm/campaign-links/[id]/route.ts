import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** DELETE /api/v1/crm/campaign-links/:id → 204 (the short link stops resolving; its leads stay). */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.crm.deleteCampaignLink(id);
    return new Response(null, { status: 204 });
  },
);
