import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { sameTerms, termsSnapshot } from "@/core/partners/partner-terms";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../../partners/partner-admin";
import { versionsDto } from "../../../partners/partner-proposal-dto";
import { contractBodyHtml } from "./proposal-body";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/partner-contracts/:id/proposals → {items[{id, number, status
 * (PROPOSED|ACCEPTED|REJECTED|WITHDRAWN|SUPERSEDED), createdAt, decidedAt,
 * decisionNote, decidedIp, signatureRequestId, document}], acceptedVersionId,
 * acceptedMatchesTerms}. Newest first. `acceptedMatchesTerms` = the accepted
 * version says exactly what the contract says (activation needs it).
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const [contract, versions] = await Promise.all([
    container.partners.getContract(id),
    container.partnerProposals.list(id),
  ]);
  const accepted = versions.find((v) => v.id === contract.acceptedVersionId && v.status === "ACCEPTED");
  return NextResponse.json({
    items: await versionsDto(versions),
    acceptedVersionId: accepted?.id ?? null,
    acceptedMatchesTerms: accepted ? sameTerms(termsSnapshot(contract), accepted.terms) : false,
  });
});

/**
 * POST /api/v1/partner-contracts/:id/proposals {html?} → 201 version (no
 * `html` = the contract's living draft). Sends the
 * proposal to the partner: freezes the terms, the vehicles and the PDF of the
 * edited text as the next version (a pending one is withdrawn). Only a draft;
 * every vehicle needs its offered rent.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requirePartnerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  // No `html` = the contract's living draft (what the editor, the chat and MCP built).
  const version = await container.partnerProposals.propose(id, await contractBodyHtml(id, body), staff.id);
  const [dto] = await versionsDto([version]);
  return NextResponse.json(dto, { status: 201 });
});
