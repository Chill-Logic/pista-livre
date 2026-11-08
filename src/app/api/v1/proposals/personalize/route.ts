import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/proposals/personalize {html, instructions} → {html}. The AI
 * assistant rewrites the proposal per the operator's instructions. HUMAN IN
 * THE LOOP: nothing is saved — the result goes back to the editor for review.
 * Assistant failing → 502.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const instructions = String(body.instructions ?? "").trim();
  if (!instructions) {
    const m = "Diga o que mudar";
    throw new ValidationError(m, { instructions: m });
  }
  const html = await container.contractAssistant.personalize({
    html: String(body.html ?? ""),
    instructions,
    mode: "proposal",
  });
  return NextResponse.json({ html });
});
