import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { contractAuthorNames, contractableRental, toContractDto } from "@/app/api/v1/contracts/contract-dto";
import { ValidationError } from "@/core/shared/errors";
import { readDismissals } from "./dismissals";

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
    const names = await contractAuthorNames(contracts, async (userId) => (await container.users.getById(userId)).name);
    return NextResponse.json({
      items: contracts.map((c) => toContractDto(c, c.documentId ? byId.get(c.documentId) : undefined, names)),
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
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      // The review is part of the flow, not a good intention: no "revisei os
      // termos", no contract (LOC-C59FGOHL went out monthly-as-weekly).
      if (body.reviewed !== true) {
        throw new ValidationError("Revise o resumo e confirme \"Revisei os termos\" antes de gerar o contrato.", {
          reviewed: "Confirme que revisou os termos",
        });
      }
      await contractableRental(id);
      const contract = await container.contracts.finalize({
        rentalId: id,
        templateId: String(body.templateId ?? ""),
        editedHtml: String(body.html ?? ""),
        byUserId: staff.id,
        dismissals: readDismissals(body.dismissals),
      });
      // The text is frozen in the contract now: the draft is done.
      await container.contractDrafts.discardForRental(id).catch((error) => {
        console.error("[contract-drafts] discard", error);
      });
      const doc = contract.documentId
        ? await container.documents.findById(contract.documentId)
        : null;
      return NextResponse.json(
        toContractDto(contract, doc ?? undefined, new Map([[staff.id, staff.name]])),
        { status: 201 },
      );
    }, apiErrorResponse);
  },
);
