import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/proposals/:id/convert-to-lead {name, phone, email?} → 201
 * {leadId}. Pulls a STANDALONE proposal into the funnel: a lead with its
 * contact (phone is required on the lead, so complete what's missing). Already
 * tied to a lead → 422.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const lead = await container.proposals.convertToLead({
      proposalId: id,
      name: String(body.name ?? ""),
      phone: String(body.phone ?? ""),
      email: String(body.email ?? "").trim() || null,
      userId: staff.id,
    });
    return NextResponse.json({ leadId: lead.id }, { status: 201 });
  },
);
