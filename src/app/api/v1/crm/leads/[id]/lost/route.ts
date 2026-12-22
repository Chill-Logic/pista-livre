import { NextResponse } from "next/server";
import { runSuspicionSweep } from "@/infra/crm/suspicion-sweep";
import { LEAD_LOST_REASONS } from "@/core/crm/lead.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { leadDetail } from "../../../lead-detail";
import { fieldError, openLeadOrFail, readJson } from "../../../lead-write";

export const OPTIONS = preflight;

const CODES = new Set<string>(LEAD_LOST_REASONS.map((r) => r.code));

/**
 * POST /api/v1/crm/leads/:id/lost {reasons: code[], note?} → detail. Marks it
 * LOST with the mapped reasons (≥ 1) + free note. Never undone: reopening
 * creates a copy. Codes: GET /crm/options → lostReasons.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const body = await readJson(req);
    const reasons = Array.isArray(body.reasons) ? body.reasons.map(String) : [];
    if (!reasons.length) fieldError("reasons", "Selecione ao menos um motivo da perda");
    if (reasons.some((r) => !CODES.has(r))) fieldError("reasons", "Motivo inválido");
    await openLeadOrFail(id);
    await container.crm.markLost(
      id,
      reasons,
      typeof body.note === "string" ? body.note : undefined,
      staff.id,
    );
    await runSuspicionSweep().catch((error) => console.warn("[suspicion] varredura falhou", error));
    return NextResponse.json(await leadDetail(id));
  },
);
