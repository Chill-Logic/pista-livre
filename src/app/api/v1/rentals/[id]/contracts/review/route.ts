import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/contracts/review {html, templateId?} → {summary[{label, value}],
 * issues[{code, message}], ai{status, findings[{id, kind, severity, quote, problem,
 * suggestion}], message?}}. Before "Gerar PDF": the rental's main terms (what was
 * agreed), where the edited text says otherwise (fixed rules — any issue BLOCKS)
 * and the review by AI (a HIGH finding blocks until justified in the POST of the
 * contract). With `templateId` it also checks the signature block and the
 * required fields left empty. Read-only (the AI call's cost is recorded).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as { html?: unknown; templateId?: unknown };
  const templateId = typeof body.templateId === "string" && body.templateId ? body.templateId : null;
  return NextResponse.json(
    await container.contracts.review(id, String(body.html ?? ""), { templateId, userId: staff.id }),
  );
});

/**
 * GET /api/v1/rentals/:id/contracts/review?documentId= → {summary, issues,
 * ai{status, findings, dismissals[{findingId, reason, byUserId, at}]}, contractId,
 * signer{channel, phone, email}}. Before "Enviar para assinatura": the same
 * review over the contract's frozen text (the AI part as recorded on the
 * contract; one from before the AI review gets it now), plus how the lessee is
 * told by default — WhatsApp when there is a phone, e-mail otherwise.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const documentId = new URL(req.url).searchParams.get("documentId") ?? "";
  if (!documentId) throw new ValidationError("Informe o contrato", { documentId: "Informe o contrato" });
  const review = await container.contracts.reviewDocument(id, documentId, staff.id);
  const rental = await container.rentals.getById(id);
  const customer = await container.customers.getById(rental.customer.id);
  const phone = (customer.phone ?? "").replace(/\D/g, "");
  return NextResponse.json({
    ...review,
    signer: {
      channel: phone.length >= 10 ? "WHATSAPP" : "EMAIL",
      phone: customer.phone ?? null,
      email: customer.email ?? null,
    },
  });
});
