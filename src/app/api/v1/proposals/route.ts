import { NextResponse } from "next/server";
import { z } from "zod";
import { container } from "@/infra/container";
import {
  apiRoute,
  matchesSearch,
  pageOf,
  parseQuery,
  preflight,
  requireBearerStaff,
} from "@/lib/api-v1";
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
 * GET /api/v1/proposals?status=SENT|ACCEPTED|REJECTED&q=&page=&pageSize= →
 * {items:[{id, status, rejectionReason, recipient{name,phone,email},
 * lead{id,name,status}|null, vehicle{id,plate,label}|null, document|null,
 * createdAt, updatedAt}], total, page, pageSize}, newest first. Same set as the
 * Next screen (the funnel's AND the standalone ones, `lead: null`), but without
 * its 200 cut: paging makes `total` the real count. Read-only.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const url = new URL(req.url);
  const { status, q } = parseQuery(querySchema, {
    status: url.searchParams.get("status") || undefined,
    q: url.searchParams.get("q") || undefined,
  });

  const proposals = (await container.proposals.listRecent(null)).filter(
    (p) =>
      (!status || p.status === status) &&
      matchesSearch(q, proposalRecipientName(p), p.recipientPhone, p.recipientEmail),
  );
  // Refs only for the page shown.
  const page = pageOf(proposals, url);
  const refs = await proposalRefs(page.items);
  return NextResponse.json({
    ...page,
    items: page.items.map((p) => toProposalItem(p, refs)),
  });
});
