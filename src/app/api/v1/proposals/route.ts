import { NextResponse } from "next/server";
import { z } from "zod";
import { container } from "@/infra/container";
import { apiRoute, matchesSearch, parseQuery, preflight, requireBearerStaff } from "@/lib/api-v1";
import {
  PROPOSAL_STATUSES,
  proposalRecipientName,
} from "@/core/proposals/proposal.entity";
import { proposalRefs, toProposalItem } from "./proposal-dto";

export const OPTIONS = preflight;

const querySchema = z.object({
  status: z.enum(PROPOSAL_STATUSES).optional(),
  q: z.string().trim().optional(),
});

/**
 * GET /api/v1/proposals?status=SENT|ACCEPTED|REJECTED&q= → {items:[{id, status,
 * rejectionReason, recipient{name,phone,email}, lead{id,name,status}|null,
 * vehicle{id,plate,label}|null, document|null, createdAt, updatedAt}]}, newest
 * first. Same set as the Next screen: the funnel's AND the standalone ones
 * (`lead: null`), which have no other screen. Read-only.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const { status, q } = parseQuery(querySchema, {
    status: url.searchParams.get("status") || undefined,
    q: url.searchParams.get("q") || undefined,
  });

  const proposals = (await container.proposals.listRecent()).filter(
    (p) =>
      (!status || p.status === status) &&
      matchesSearch(q, proposalRecipientName(p), p.recipientPhone, p.recipientEmail),
  );
  const refs = await proposalRefs(proposals);
  return NextResponse.json({
    items: proposals.map((p) => toProposalItem(p, refs)),
  });
});
