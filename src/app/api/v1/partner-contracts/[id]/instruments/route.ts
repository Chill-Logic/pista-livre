import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { z } from "zod";
import { PARTNER_INSTRUMENT_KINDS } from "@/core/partners/partner.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../../partners/partner-admin";
import { instrumentsDto } from "./instrument-dto";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/partner-contracts/:id/instruments → {items[{id, kind, title,
 * allowed, document, generatedAt, createdAt}], available[{kind, title}]}.
 * The contract's other documents (today the contribution term of an
 * investment): each has its own living text and PDF, goes with the proposal
 * and in the same signature envelope.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const contract = await container.partners.getContract(id);
  return NextResponse.json(await instrumentsDto(contract, await container.partners.listInstruments(id)));
});

const addSchema = z.object({ kind: z.enum(PARTNER_INSTRUMENT_KINDS), title: z.string().max(120).nullish() });

/**
 * POST /api/v1/partner-contracts/:id/instruments {kind, title?} → 201 the list.
 * Adds the document: CONTRIBUTION_TERM at most once (adding again returns the
 * same); CUSTOM ("Outro termo") needs a `title` and can repeat (names differ). Only while the
 * contract can be worked on (409 otherwise); 422 if the kind doesn't fit the
 * contract type.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const parsed = addSchema.safeParse(await readJsonBody(req));
  if (!parsed.success) {
    const onTitle = parsed.error.issues.some((i) => i.path[0] === "title");
    throw onTitle
      ? new ValidationError("O nome do termo tem no máximo 120 caracteres", { title: "No máximo 120 caracteres" })
      : new ValidationError("Escolha o documento", { kind: "Escolha o documento" });
  }
  await container.partnerProposals.addInstrument(id, parsed.data.kind, parsed.data.title ?? null);
  const contract = await container.partners.getContract(id);
  // Other screens on this contract (another tab, the assistant's) follow.
  container.eventBus.publish({
    type: "partner_contract.updated",
    payload: { id: contract.id, partnerId: contract.partnerId, via: "editor" },
  });
  return NextResponse.json(await instrumentsDto(contract, await container.partners.listInstruments(id)), { status: 201 });
});
