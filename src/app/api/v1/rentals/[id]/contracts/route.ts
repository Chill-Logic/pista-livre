import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { contractableRental, toContractDto } from "@/app/api/v1/contracts/contract-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/contracts → {items[{id, rentalId, status, templateId,
 * templateVersion, signedAt, createdAt, document|null}]}, newest first.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.rentals.getById(id); // 404
    const contracts = await container.contracts.listByRental(id);
    const docs = await container.documents.byIds(
      contracts.map((c) => c.documentId).filter((v): v is string => Boolean(v)),
    );
    const byId = new Map(docs.map((d) => [d.id, d]));
    return NextResponse.json({
      items: contracts.map((c) => toContractDto(c, c.documentId ? byId.get(c.documentId) : undefined)),
    });
  },
);

/**
 * POST /api/v1/rentals/:id/contracts {templateId, html (the edited body, from
 * /draft)} → 201 contract. IK. Freezes the snapshot, renders the PDF
 * (Chromium) with the signature block re-derived server-side (never the
 * client's) and attaches it to the rental under "Contrato"; the rental's
 * drafts are discarded. Retroactive → 409;
 * no valid CNH → 422 `fields.cnh`; empty → 422.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      await contractableRental(id);
      const contract = await container.contracts.finalize({
        rentalId: id,
        templateId: String(body.templateId ?? ""),
        editedHtml: String(body.html ?? ""),
      });
      // The text is frozen in the contract now: the draft is done.
      await container.contractDrafts.discardForRental(id).catch((error) => {
        console.error("[contract-drafts] discard", error);
      });
      const doc = contract.documentId
        ? await container.documents.findById(contract.documentId)
        : null;
      return NextResponse.json(toContractDto(contract, doc ?? undefined), { status: 201 });
    }, apiErrorResponse);
  },
);
