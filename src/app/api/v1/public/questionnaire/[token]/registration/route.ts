import { NextResponse } from "next/server";
import { sweepSuspectsSoon } from "@/infra/crm/suspicion-sweep";
import { container } from "@/infra/container";
import { ApiError, apiRoute, preflight } from "@/lib/api-v1";
import { buildHandoffLink } from "@/lib/questionnaire-handoff";
import { parseClientSignals, requestSignals, visitorIdOf } from "../../../public-dto";
import { guardStep, loadSession } from "../session";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ token: string }> };

const FIELDS = [
  "name", "email", "phone", "document", "birthDate", "nationality", "maritalStatus",
  "profession", "rg", "addressLine", "addressNumber", "complement", "neighborhood",
  "city", "state", "zip", "driverLicense", "driverLicenseIssuedAt", "driverLicenseValidUntil",
] as const;

/**
 * POST /api/v1/public/questionnaire/:token/registration (multipart: the fields
 * of the customer's registration + `cnhFile` optional) → {whatsappUrl | null}.
 * Step 3: creates (or reuses, by CPF) the customer, as the Next form did. Then
 * the message goes FROM the customer to the company on WhatsApp, and what he
 * sends is logged on the lead. That part is best effort: the registration is
 * already saved.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const { token } = await params;
  const opened = await loadSession(token);

  const form = await req.formData().catch(() => {
    throw new ApiError("VALIDATION_ERROR", 422, "Envie o formulário do cadastro");
  });
  await guardStep(req, "public:questionnaire:submit", visitorIdOf(form.get("signals")));
  const field = (key: string) => String(form.get(key) ?? "").trim();
  const input = Object.fromEntries(FIELDS.map((key) => [key, field(key)])) as Record<
    (typeof FIELDS)[number],
    string
  >;
  const file = form.get("cnhFile");
  const cnh =
    file instanceof File && file.size > 0
      ? {
          filename: file.name,
          contentType: file.type || "application/octet-stream",
          body: Buffer.from(await file.arrayBuffer()),
        }
      : null;

  await container.questionnaire.submitRegistration(token, input, cnh);
  await container.leadSignals.record(
    opened.leadId,
    "REGISTRATION",
    "SITE",
    requestSignals(req.headers),
    parseClientSignals(form.get("signals")),
  );
  // A suspect lead's customer and files go to quarantine (best effort).
  sweepSuspectsSoon();

  try {
    const link = buildHandoffLink(await container.questionnaire.handoff(token));
    const session = await container.questionnaire.getSession(token);
    if (session.leadId) {
      await container.crm.addActivity(
        session.leadId,
        "WHATSAPP",
        `Cadastro concluído no questionário. Mensagem enviada à locadora:\n${link.message}`,
      );
    }
    return NextResponse.json({ whatsappUrl: link.url });
  } catch (error) {
    console.warn("[api/v1 questionario] handoff de WhatsApp falhou:", error);
    return NextResponse.json({ whatsappUrl: null });
  }
});
