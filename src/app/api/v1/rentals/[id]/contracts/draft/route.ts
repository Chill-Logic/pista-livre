import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { cnhDto, contractableRental } from "@/app/api/v1/contracts/contract-dto";
import { toContractDraftDto } from "@/app/api/v1/contract-drafts/contract-draft-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/contracts/draft?templateId= → {...draft (id, html,
 * version, updatedVia, updatedAt, canUndo), cnh{ok, number, issuedAt,
 * validUntil}, aiEnabled}. The rental's draft for this template, SAVED on the
 * server (the editor, the chat and MCP edit the same text; PUT
 * /contract-drafts/:id saves): the one in progress, or a new one merged from
 * the template (caução clause by the rental's type; the signature block
 * stays out — re-derived on preview/generate). Gone once the contract is
 * generated. No valid CNH → 422 `fields.cnh`; retroactive → 409. Raw HTML:
 * sanitize before rendering.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const templateId = new URL(req.url).searchParams.get("templateId") ?? "";
    if (!templateId) {
      throw new ValidationError("Escolha o modelo", { templateId: "Escolha o modelo" });
    }
    const { customer } = await contractableRental(id);
    const draft = await container.contractDrafts.open(id, templateId, { via: "editor", userId: staff.id });
    return NextResponse.json({
      ...toContractDraftDto(draft),
      cnh: cnhDto(customer),
      aiEnabled: await container.contractAssistant.isEnabled(),
    });
  },
);
