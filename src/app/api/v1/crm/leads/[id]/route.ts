import { withSignatures } from "@/app/api/v1/document-dto";
import { readJsonBody } from "@/lib/read-json-body";
import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { leadDetail } from "../../lead-detail";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/crm/leads/:id → the lead + activity trail (with attachments),
 * reopen chain, proposals, questionnaire and the plan picked in it. The
 * questionnaire's `draft` (encrypted, has CPF/RG/address) is NEVER exposed —
 * only what the gestão page shows: link/validity, step and when it was sent.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await withSignatures(await leadDetail(id)));
});

/** PATCH /api/v1/crm/leads/:id {notes} → detail. The lead's free observation (blank clears it). */
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.crm.getLead(id); // 404
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  if (typeof body.notes !== "string" && body.notes !== null) {
    throw new ValidationError("Dados inválidos", { notes: "Informe a observação" });
  }
  await container.crm.updateNotes(id, body.notes ?? "");
  return NextResponse.json(await withSignatures(await leadDetail(id)));
});

/** DELETE /api/v1/crm/leads/:id → 204 (with its activity trail and attachments). */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.crm.getLead(id); // 404
  await container.crm.deleteLead(id);
  return new Response(null, { status: 204 });
});
