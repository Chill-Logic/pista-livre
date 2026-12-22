import { container } from "@/infra/container";
import { ApiError } from "@/lib/api-v1";
import { guardSubmit } from "../../public-dto";
import { isDomainError } from "@/core/shared/errors";
import type { QuestionnaireSession } from "@/core/questionnaire/questionnaire.entity";

/** The live session, or 410 with the domain's message (unknown = expired). */
export async function loadSession(token: string): Promise<QuestionnaireSession> {
  try {
    return await container.questionnaire.getSession(token);
  } catch (error) {
    if (isDomainError(error) && error.code === "VALIDATION_ERROR") {
      throw new ApiError("QUESTIONNAIRE_UNAVAILABLE", 410, error.message);
    }
    throw error;
  }
}

/**
 * Guard of the steps of an open questionnaire (limits, block list, server/VPN
 * network). A blocked visitor sees the same 410 as an expired link — no hint
 * that the team caught it.
 */
export async function guardStep(req: Request, bucket: string, visitorId?: string | null): Promise<void> {
  const { silent } = await guardSubmit(req, { bucket, kind: "step", visitorId });
  if (silent) {
    throw new ApiError(
      "QUESTIONNAIRE_UNAVAILABLE",
      410,
      "Este link não está mais válido. Fale com a gente pra receber um novo.",
    );
  }
}
