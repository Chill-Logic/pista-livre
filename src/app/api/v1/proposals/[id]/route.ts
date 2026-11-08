import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { proposalRefs, toProposalItem } from "../proposal-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/proposals/:id → the list item + `template{id,name,version}|null`,
 * `clauses[{key,label}]` (the optional clauses that went in) and `renderedHtml`
 * — the frozen snapshot (terms already merged in), RAW: sanitize before
 * rendering.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const proposal = await container.proposals.getById(id);
    const [refs, template] = await Promise.all([
      proposalRefs([proposal]),
      proposal.templateId
        ? container.proposalTemplates.getById(proposal.templateId).catch(() => null)
        : null,
    ]);

    // A clause removed from the template since still went into this proposal:
    // keep its key as the label rather than drop it.
    const clauseLabel = new Map(template?.clauses.map((c) => [c.key, c.label]));

    return NextResponse.json({
      ...toProposalItem(proposal, refs),
      template: template
        ? { id: template.id, name: template.name, version: proposal.templateVersion }
        : null,
      clauses: proposal.selectedClauses.map((key) => ({
        key,
        label: clauseLabel.get(key) ?? key,
      })),
      renderedHtml: proposal.renderedHtml,
    });
  },
);

/** DELETE /api/v1/proposals/:id → 204 (its PDF goes with it). */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.proposals.delete(id);
    return new Response(null, { status: 204 });
  },
);
