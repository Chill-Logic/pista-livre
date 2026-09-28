import {
  buildRegistrationBriefing,
  whatsappUrl,
} from "@/core/questionnaire/questionnaire-briefing";
import type { QuestionnaireHandoff } from "@/core/questionnaire/questionnaire.service";
import { planPriceLabel, planTermsLabel } from "./plan-view";

export interface HandoffLink {
  message: string;
  /** null quando a empresa ainda não configurou o WhatsApp de atendimento. */
  url: string | null;
}

/** Briefing + link do WhatsApp a partir dos dados crus do questionário. */
export function buildHandoffLink(handoff: QuestionnaireHandoff): HandoffLink {
  const message = buildRegistrationBriefing({
    customerName: handoff.customerName,
    companyName: handoff.companyName,
    plan: handoff.plan,
    desiredVehicle: handoff.desiredVehicle,
    planPrice: handoff.plan ? planPriceLabel(handoff.plan) : null,
    planTerms: handoff.plan ? planTermsLabel(handoff.plan) : null,
  });

  return {
    message,
    url: handoff.whatsappNumber
      ? whatsappUrl(handoff.whatsappNumber, message)
      : null,
  };
}
