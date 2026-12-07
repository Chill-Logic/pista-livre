import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/contracts/review {html, templateId?} → {summary[{label, value}],
 * issues[{code, message}]}. Before "Gerar PDF": the rental's main terms (what
 * was agreed) and where the edited text says otherwise. With `templateId` it
 * also checks the signature block and the required fields left empty. Any
 * issue BLOCKS generating (finalize re-runs it). Read-only.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { html?: unknown; templateId?: unknown };
  const templateId = typeof body.templateId === "string" && body.templateId ? body.templateId : null;
  return NextResponse.json(
    await container.contracts.review(id, String(body.html ?? ""), { templateId }),
  );
});

/**
 * GET /api/v1/rentals/:id/contracts/review?documentId= → {summary, issues,
 * signer{channel, phone, email}}. Before "Enviar para assinatura": the same
 * review over the contract's frozen text, plus how the lessee is told by
 * default — WhatsApp when there is a phone (the public lives on it), e-mail
 * otherwise. Read-only.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const documentId = new URL(req.url).searchParams.get("documentId") ?? "";
  if (!documentId) throw new ValidationError("Informe o contrato", { documentId: "Informe o contrato" });
  const review = await container.contracts.reviewDocument(id, documentId);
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
