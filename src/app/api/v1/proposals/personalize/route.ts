import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/proposals/personalize {html, instructions, leadId?} → {html}. The AI
 * assistant rewrites the proposal per the operator's instructions. HUMAN IN
 * THE LOOP: nothing is saved — the result goes back to the editor for review.
 * Assistant failing → 502. The call's tokens/cost are recorded against the
 * staff and the CRM lead (`leadId`, when the proposal comes from one).
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const instructions = String(body.instructions ?? "").trim();
  if (!instructions) {
    const m = "Diga o que mudar";
    throw new ValidationError(m, { instructions: m });
  }
  const html = await container.contractAssistant.personalize({
    html: String(body.html ?? ""),
    instructions,
    mode: "proposal",
    trace: {
      userId: staff.id,
      origin: typeof body.leadId === "string" && body.leadId
        ? { type: "LEAD", id: body.leadId }
        : { type: "PROPOSAL_DRAFT", id: null },
    },
  });
  return NextResponse.json({ html });
});
