import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { leadDetail } from "../../../lead-detail";

export const OPTIONS = preflight;

/**
 * POST /api/v1/crm/leads/:id/questionnaire → detail (see `questionnaire.link`).
 * Creates the public questionnaire link — or REUSES the open one, so clicking
 * twice never invalidates a link already sent to the prospect.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.questionnaire.createForLead(id); // 404
    return NextResponse.json(await leadDetail(id));
  },
);
