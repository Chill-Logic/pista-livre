import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { proposalItemById } from "../../proposal-write";

export const OPTIONS = preflight;

/** POST /api/v1/proposals/:id/reject {reason} → item (REJECTED; reason required → 422 `fields.reason`). */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const reason = String(body.reason ?? "").trim();
    if (!reason) {
      const m = "Informe o motivo da recusa";
      throw new ValidationError(m, { reason: m });
    }
    const p = await container.proposals.markRejected(id, reason);
    if (p.leadId) {
      await container.crm.addActivity(p.leadId, "NOTE", `Proposta recusada: ${reason}`, staff.id);
    }
    return NextResponse.json(await proposalItemById(id));
  },
);
