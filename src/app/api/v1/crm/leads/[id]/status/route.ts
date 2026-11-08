import { NextResponse } from "next/server";
import { SELECTABLE_LEAD_STATUSES, type LeadStatus } from "@/core/crm/lead.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { leadDetail } from "../../../lead-detail";
import { fieldError, openLeadOrFail, readJson } from "../../../lead-write";

export const OPTIONS = preflight;

/**
 * PATCH /api/v1/crm/leads/:id/status {status} → detail. Moves the funnel stage
 * (logs STATUS_CHANGE in the trail). LOST is not a stage you pick — use
 * POST /lost (it requires reasons). Terminal leads (LOST/WON) → 422.
 */
export const PATCH = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const { status } = await readJson(req);
    if (!(SELECTABLE_LEAD_STATUSES as string[]).includes(String(status))) {
      fieldError(
        "status",
        status === "LOST" ? "Para perder o lead, informe os motivos" : "Estágio inválido",
      );
    }
    await openLeadOrFail(id);
    await container.crm.moveStatus(id, status as LeadStatus, staff.id);
    return NextResponse.json(await leadDetail(id));
  },
);
