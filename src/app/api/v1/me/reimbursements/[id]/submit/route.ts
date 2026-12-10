import { NextResponse } from "next/server";
import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/reimbursements/:id/submit — "envio concluído": the portal
 * calls it after the last receipt went up. Only then the team is told
 * ("Reembolso pedido", with the files counted). Idempotent: a second call
 * changes nothing. Without it, the job tells the team after a few minutes.
 * → 200 {id, submitted (true = this call sent the notice), documents}.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const customer = await requireBearerCustomer(req);
  const { id } = await params;
  const request = await container.reimbursements.getById(id);
  if (!request || request.customerId !== customer.id) throw new NotFoundError("Reimbursement", id);
  const submitted = await container.reimbursements.submit(id);
  const documents = await container.documents.listByOwner("REIMBURSEMENT", id);
  return NextResponse.json({ id, submitted, documents: documents.map(toDocumentDto) });
});
