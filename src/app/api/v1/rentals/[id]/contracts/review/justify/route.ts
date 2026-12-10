import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readDismissals } from "../../dismissals";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/contracts/review/justify {documentId,
 * dismissals[{findingId, reason}]} → the AI review as recorded {status,
 * findings, dismissals}. Before "Enviar para assinatura": the justifications
 * for the AI's HIGH findings of a generated contract (who and when are
 * stamped). Only valid ones count (existing finding, reason of 10+ letters).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const documentId = typeof body.documentId === "string" ? body.documentId : "";
  if (!documentId) throw new ValidationError("Informe o contrato", { documentId: "Informe o contrato" });
  return NextResponse.json(
    await container.contracts.justifyDocument(id, documentId, readDismissals(body.dismissals), staff.id),
  );
});
