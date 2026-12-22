"use server";

import { headers } from "next/headers";
import { container } from "@/infra/container";
import { guardPublicSubmit } from "@/lib/public-guard";
import { runAction } from "@/lib/action-result";
import { readTouch, str } from "@/lib/public-form";
import type { LeadCaptureState } from "@/components/organisms/lead-capture-form";

/**
 * Public lead capture (landing /quero-alugar). No auth — rate-limited by IP and
 * honeypot-guarded. Attribution: last-touch from the current URL (hidden fields)
 * and first-touch from a durable cookie captured on the first visit.
 *
 * Abre também a sessão do questionário: quem quiser adiantar já segue pro fluxo
 * de qualificação sem esperar o SDR chamar.
 */
export async function createLeadPublicAction(
  _prev: LeadCaptureState,
  formData: FormData,
): Promise<LeadCaptureState> {
  // Honeypot — bots fill this; silently succeed without creating.
  if (str(formData, "website")) return { ok: true };

  const h = await headers();
  // Legacy page (redirects to the SPA): same guard as the API; without a
  // Turnstile token it is refused once the challenge is on.
  const guard = await guardPublicSubmit(h, { bucket: "public:start", kind: "start", human: true });
  if (!guard.ok) return guard.silent ? { ok: true } : { error: guard.message };
  const ip = guard.ip ?? "unknown";

  let token: string | null = null;
  const result = await runAction(async () => {
    const now = new Date();
    const last = readTouch(formData, "last");
    last.touchAt = now;
    const first = readTouch(formData, "first");
    if (!first.touchAt) first.touchAt = now;

    const session = await container.questionnaire.startPublic({
      name: str(formData, "name"),
      phone: str(formData, "phone"),
      email: str(formData, "email") || null,
      desiredModelId: str(formData, "desiredModelId") || null,
      desiredVehicle: str(formData, "desiredVehicle") || null,
      campaignCode: str(formData, "ref") || null,
      first,
      last,
    });
    token = session.token;
    await container.leadSignals.record(
      session.leadId,
      "LEAD_CREATED",
      "LEGACY_FORM",
      {
        ip: ip === "unknown" ? null : ip,
        userAgent: h.get("user-agent"),
        acceptLanguage: h.get("accept-language"),
      },
      null,
    );
  });

  if (!result.ok) return result;
  return { ok: true, questionnaireUrl: token ? `/questionario/${token}` : undefined };
}
