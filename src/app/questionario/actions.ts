"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { guardPublicSubmit } from "@/lib/public-guard";
import { runAction, type ActionState } from "@/lib/action-result";
import { readTouch, str } from "@/lib/public-form";
import { buildHandoffLink } from "@/lib/questionnaire-handoff";
import type { RegistrationState } from "@/components/organisms/questionnaire-registration-form";

/**
 * Todo o fluxo é público: a mesma guarda da API (limite por IP, bloqueio,
 * rede de servidor e, na entrada, o Turnstile — que estas páginas antigas não
 * têm: elas redirecionam para o webapp, então aqui a entrada fica recusada
 * quando o desafio está ligado).
 */
async function guardPublicRate(bucket: string): Promise<string | null> {
  const start = bucket.endsWith(":start");
  const guard = await guardPublicSubmit(await headers(), {
    bucket: start ? "public:start" : bucket,
    kind: start ? "start" : "step",
    human: start,
  });
  if (guard.ok) return null;
  return guard.silent
    ? "Este link não está mais válido. Fale com a gente pra receber um novo."
    : guard.message;
}

/** Entrada anônima: quem chega pelo link de campanha se identifica aqui. */
export async function startQuestionnaireAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (str(formData, "website")) return { ok: true }; // honeypot
  const blocked = await guardPublicRate("questionario:start");
  if (blocked) return { error: blocked };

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
  });

  if (!result.ok) return result;
  redirect(`/questionario/${token}`);
}

export async function saveQualificationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const blocked = await guardPublicRate("questionario:step");
  if (blocked) return { error: blocked };
  const token = str(formData, "token");

  const result = await runAction(async () => {
    await container.questionnaire.saveQualification(token, {
      workApps: formData.getAll("workApps").map(String).filter(Boolean),
      appsExperience: str(formData, "appsExperience"),
      incomeType: str(formData, "incomeType") as never,
      wantsOwnVehicle: str(formData, "wantsOwnVehicle") === "yes",
    });
  });
  if (result.ok) revalidatePath(`/questionario/${token}`);
  return result;
}

export async function choosePlanAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const blocked = await guardPublicRate("questionario:step");
  if (blocked) return { error: blocked };
  const token = str(formData, "token");

  const result = await runAction(async () => {
    await container.questionnaire.choosePlan(token, str(formData, "planId"));
  });
  if (result.ok) revalidatePath(`/questionario/${token}`);
  return result;
}

export async function submitRegistrationAction(
  _prev: RegistrationState,
  formData: FormData,
): Promise<RegistrationState> {
  const blocked = await guardPublicRate("questionario:submit");
  if (blocked) return { error: blocked };
  const token = str(formData, "token");

  const result = await runAction(async () => {
    const file = formData.get("cnhFile");
    const cnh =
      file instanceof File && file.size > 0
        ? {
            filename: file.name,
            contentType: file.type || "application/octet-stream",
            body: Buffer.from(await file.arrayBuffer()),
          }
        : null;

    await container.questionnaire.submitRegistration(
      token,
      {
        name: str(formData, "name"),
        email: str(formData, "email"),
        phone: str(formData, "phone"),
        document: str(formData, "document"),
        birthDate: str(formData, "birthDate"),
        nationality: str(formData, "nationality"),
        maritalStatus: str(formData, "maritalStatus"),
        profession: str(formData, "profession"),
        rg: str(formData, "rg"),
        addressLine: str(formData, "addressLine"),
        addressNumber: str(formData, "addressNumber"),
        complement: str(formData, "complement"),
        neighborhood: str(formData, "neighborhood"),
        city: str(formData, "city"),
        state: str(formData, "state"),
        zip: str(formData, "zip"),
        driverLicense: str(formData, "driverLicense"),
        driverLicenseIssuedAt: str(formData, "driverLicenseIssuedAt"),
        driverLicenseValidUntil: str(formData, "driverLicenseValidUntil"),
      },
      cnh,
    );
  });

  if (!result.ok) return result;
  revalidatePath(`/questionario/${token}`);

  // Fecho: a mensagem vai do cliente PRA locadora (ele manda do WhatsApp dele),
  // e o que ele mandou fica na trilha do lead — o SDR abre a conversa sabendo o
  // que já foi combinado. Best-effort: o cadastro já está salvo, então nada
  // aqui pode derrubar o envio.
  try {
    const handoff = await container.questionnaire.handoff(token);
    const link = buildHandoffLink(handoff);
    const session = await container.questionnaire.getSession(token);
    if (session.leadId) {
      await container.crm.addActivity(
        session.leadId,
        "WHATSAPP",
        `Cadastro concluído no questionário. Mensagem enviada à locadora:\n${link.message}`,
      );
    }
    return { ok: true, whatsappUrl: link.url ?? undefined };
  } catch (error) {
    console.warn("[questionario] handoff de WhatsApp falhou:", error);
    return { ok: true };
  }
}
