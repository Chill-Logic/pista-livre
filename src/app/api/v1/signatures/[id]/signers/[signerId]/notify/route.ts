import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** POST /api/v1/signatures/:id/signers/:signerId/notify → 204. "Reenviar": notifies that signer again (SENT only). */
export const POST = apiRoute<{ params: Promise<{ id: string; signerId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id, signerId } = await params;
    await container.signatureRequests.notifySigner(id, signerId);
    return new Response(null, { status: 204 });
  },
);
