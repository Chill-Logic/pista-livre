import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** POST /api/v1/crm/campaign-links/:id/test-lead → 201 {leadId}. "Simular lead": a TEST lead (out of metrics) as if it came through the link. */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const lead = await container.crm.createTestLead(id, staff.id);
    return NextResponse.json({ leadId: lead.id }, { status: 201 });
  },
);
