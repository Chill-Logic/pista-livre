import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** DELETE /api/v1/inspection-requirements/:id → 204. Past inspections keep their items. */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.inspectionRequirements.delete(id);
    return new Response(null, { status: 204 });
  },
);
