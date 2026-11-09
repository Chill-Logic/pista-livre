import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { cnhDto, contractableRental } from "@/app/api/v1/contracts/contract-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/contracts/draft?templateId= → {html, cnh{ok, number,
 * issuedAt, validUntil}, aiEnabled}. The contract BODY merged for the editor
 * (caução clause by the rental's type; the signature block stays out — it's
 * re-derived on preview/generate). Nothing is saved. No valid CNH → 422
 * `fields.cnh`; retroactive → 409. Raw HTML: sanitize before rendering.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const templateId = new URL(req.url).searchParams.get("templateId") ?? "";
    if (!templateId) {
      throw new ValidationError("Escolha o modelo", { templateId: "Escolha o modelo" });
    }
    const { customer } = await contractableRental(id);
    const { html } = await container.contracts.buildDraft(id, templateId);
    return NextResponse.json({
      html,
      cnh: cnhDto(customer),
      aiEnabled: await container.contractAssistant.isEnabled(),
    });
  },
);
