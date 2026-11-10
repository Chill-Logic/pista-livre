import { container } from "@/infra/container";
import { ApiError } from "@/lib/api-v1";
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
