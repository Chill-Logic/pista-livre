import { NextResponse } from "next/server";
import { SDR_ACTIVITY_TYPES, type LeadActivityType } from "@/core/crm/lead.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { fieldError, readJson } from "../../../lead-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/crm/leads/:id/activities {type, note?} → 201 {id, type, note,
 * createdByName, createdAt, documents: []}. SDR types only (STATUS_CHANGE is
 * automatic). Works on closed leads too (the gestão allows it). Attachments:
 * POST /documents with ownerType=LEAD_ACTIVITY, ownerId=<this id>.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const body = await readJson(req);
    const type = String(body.type ?? "");
    if (!(SDR_ACTIVITY_TYPES as string[]).includes(type)) {
      fieldError("type", "Tipo de atividade inválido");
    }
    const a = await container.crm.addActivity(
      id,
      type as LeadActivityType,
      typeof body.note === "string" ? body.note : "",
      staff.id,
    ); // 404
    return NextResponse.json(
      {
        id: a.id,
        type: a.type,
        note: a.note,
        createdByName: staff.name,
        createdAt: a.createdAt,
        documents: [],
      },
      { status: 201 },
    );
  },
);
