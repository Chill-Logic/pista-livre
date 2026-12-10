import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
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
import { proposalItemById, readClauses, readInputs, readTarget } from "./proposal-write";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse } from "@/lib/api-v1";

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

/**
 * POST /api/v1/proposals {leadId? | recipient{…}, templateId, inputs{…},
 * clauses[], html (the edited one, from /draft)} → 201 item. IK. Issues it:
 * frozen HTML snapshot + PDF (owned by the lead, or by the proposal itself when
 * standalone) + Proposal SENT; on a lead, a note in its trail.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return idempotent(req, staff.id, async () => {
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const target = readTarget(body);
    const proposal = await container.proposals.finalize({
      target,
      templateId: String(body.templateId ?? ""),
      inputs: readInputs(body),
      selectedClauses: readClauses(body),
      editedHtml: String(body.html ?? ""),
    });
    if (target.leadId) {
      await container.crm.addActivity(target.leadId, "NOTE", "Proposta de locação emitida", staff.id);
    }
    return NextResponse.json(await proposalItemById(proposal.id), { status: 201 });
  }, apiErrorResponse);
});
