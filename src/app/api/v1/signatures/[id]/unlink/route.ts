import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/signatures/:id/unlink → 204. Deletes the request HERE and leaves
 * the envelope as it is at the provider — the way out of a wrong retroactive
 * link, and of a sent request whose envelope the provider won't cancel.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.signatureRequests.unlink(id);
    return new Response(null, { status: 204 });
  },
);
