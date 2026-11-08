import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { proposalItemById } from "../../proposal-write";

export const OPTIONS = preflight;

/** POST /api/v1/proposals/:id/accept → item (ACCEPTED; on a lead, a note in its trail). */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const p = await container.proposals.markAccepted(id);
    if (p.leadId) {
      await container.crm.addActivity(p.leadId, "NOTE", "Proposta aceita pelo lead", staff.id);
    }
    return NextResponse.json(await proposalItemById(id));
  },
);
