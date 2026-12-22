import { NextResponse } from "next/server";
import { runSuspicionSweep } from "@/infra/crm/suspicion-sweep";
import { DISCARD_REASONS } from "@/core/crm/lead.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { fieldError, readJson } from "../../lead-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/crm/leads/discard {ids: string[], reason: INVALID|DUPLICATE,
 * note?} → {discarded, skipped}. "Descartar" in bulk from the CRM table: each
 * OPEN lead becomes LOST with the reason (trail records who); won/lost leads
 * are skipped. Nothing is deleted; discarded leads leave the funnel counts.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = await readJson(req);
  const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean).slice(0, 200) : [];
  if (!ids.length) fieldError("ids", "Selecione ao menos um lead");
  const reason = String(body.reason ?? "");
  if (!(DISCARD_REASONS as readonly string[]).includes(reason)) {
    fieldError("reason", "Motivo inválido");
  }
  const note = typeof body.note === "string" ? body.note : undefined;
  await runSuspicionSweep().catch((error) => console.warn("[suspicion] varredura falhou", error));
  return NextResponse.json(
    await container.crm.discardLeads(ids, reason as (typeof DISCARD_REASONS)[number], note, staff.id),
  );
});
