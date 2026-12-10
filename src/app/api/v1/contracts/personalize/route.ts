import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ApiError, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { ValidationError, isDomainError } from "@/core/shared/errors";
import { container } from "@/infra/container";

export const OPTIONS = preflight;

/**
 * POST /api/v1/contracts/personalize {html, instructions, rentalId?} → {html}. The AI
 * assistant rewrites the contract per the operator's instructions — HUMAN IN
 * THE LOOP, nothing is saved. Assistant off (`aiEnabled: false`) or failing →
 * 502 PROVIDER_ERROR. The call's tokens/cost are recorded against the staff
 * and the rental (`rentalId`, when sent).
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const instructions = String(body.instructions ?? "").trim();
  if (!instructions) throw new ValidationError("Diga o que mudar", { instructions: "Diga o que mudar" });
  try {
    const html = await container.contractAssistant.personalize({
      html: String(body.html ?? ""),
      instructions,
      trace: {
        userId: staff.id,
        origin: typeof body.rentalId === "string" && body.rentalId
          ? { type: "RENTAL", id: body.rentalId }
          : { type: "CONTRACT_DRAFT", id: null },
      },
    });
    return NextResponse.json({ html });
  } catch (error) {
    if (isDomainError(error) && error.code === "VALIDATION_ERROR") throw error;
    console.error("[api/v1 contracts/personalize]", error);
    throw new ApiError("PROVIDER_ERROR", 502, "Falha ao personalizar com a IA. Tente novamente.");
  }
});
