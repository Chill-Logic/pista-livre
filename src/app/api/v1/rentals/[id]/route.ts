import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { toDocumentDto, withSignatures } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toRentalDetailDto } from "../rental-dto";
import { rentalSignatureFields } from "../rental-signature";
import { rentalBillingDayLabel } from "@/app/api/v1/me/me-dto";
import { terminationDto } from "./termination/termination-write";
import { assertRentalRefs, pickRentalBody } from "../rental-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id → detail + `documents[]` (ownerType=RENTAL, contracts
 * included — the SPA splits them by category, like the gestão does).
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const rental = await container.rentals.getById(id); // 404 if missing
    const documents = await container.documents.listByOwner("RENTAL", id);
    return NextResponse.json(await withSignatures({
      ...toRentalDetailDto(rental),
      /** The lessee's CPF, for the rental summary (staff only). */
      customer: { id: rental.customer.id, name: rental.customer.name, document: rental.customer.document },
      billingDayLabel: await rentalBillingDayLabel(rental),
      termination: await terminationDto(rental),
      // Vehicle out before the contract was signed: a warning until the end.
      ...(await rentalSignatureFields(rental)),
      documents: documents.map(toDocumentDto),
    }));
  },
);

/**
 * PUT /api/v1/rentals/:id (same body as POST minus status/source; replaces) →
 * the rental. A new rate/period becomes a value segment FROM TODAY (history is
 * never rewritten); nothing is billed. Status changes go through
 * PATCH /rentals/:id/status.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    await container.rentals.getById(id); // 404 before validating refs
    await assertRentalRefs(body);
    const rental = await container.rentals.update(id, pickRentalBody(body) as never);
    return NextResponse.json(toRentalDetailDto(rental));
  },
);

/**
 * DELETE /api/v1/rentals/:id → 204 (+ its documents). With payments → 409.
 * Row first, files after (polymorphic, no FK): a refused delete loses nothing.
 * The vehicle it held is released (free, or follows another open rental).
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const docs = await container.documents.listByOwner("RENTAL", id);
    await container.rentals.delete(id); // 404 / 409
    for (const doc of docs) await container.documents.delete(doc.id);
    await container.notes.deleteAllOf("RENTAL", id);
    return new Response(null, { status: 204 });
  },
);
