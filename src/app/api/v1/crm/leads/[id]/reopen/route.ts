import { NextResponse } from "next/server";
import { isTerminalLeadStatus } from "@/core/crm/lead.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { leadDetail } from "../../../lead-detail";
import { fieldError, readJson } from "../../../lead-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/crm/leads/:id/reopen {reason} → 201 + the NEW lead's detail.
 * Only LOST/WON leads; the original stays intact (history) and the copy points
 * at it (`reopenedFromId`, `chain`).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const body = await readJson(req);
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason) fieldError("reason", "Informe o motivo da retomada");
    const lead = await container.crm.getLead(id); // 404
    if (!isTerminalLeadStatus(lead.status)) {
      throw new ValidationError("Só lead ganho ou perdido pode ser retomado");
    }
    const copy = await container.crm.reopenLead(id, reason, staff.id);
    return NextResponse.json(await leadDetail(copy.id), { status: 201 });
  },
);
