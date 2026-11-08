import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { assertNotInSignature } from "@/app/api/v1/documents/document-write";

export const OPTIONS = preflight;

/**
 * DELETE /api/v1/contracts/:id → 204. Its generated PDF goes with it — so a
 * contract whose PDF is under a signature request → 409 (delete the request
 * first; the gestão doesn't check and the request would vanish by cascade).
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const contract = await container.contracts.getById(id); // 404
    if (contract.documentId) await assertNotInSignature([contract.documentId]);
    await container.contracts.delete(id);
    return new Response(null, { status: 204 });
  },
);
