import { NextResponse } from "next/server";
import { sweepSuspectsSoon } from "@/infra/crm/suspicion-sweep";
import { DEFAULT_NATIONALITY, MARITAL_STATUSES } from "@/core/customers/customer.entity";
import type { UploadedFile } from "@/core/questionnaire/questionnaire.service";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { sniffAttachmentType } from "@/lib/ai-tools/attachments";
import { ApiError, apiRoute, preflight } from "@/lib/api-v1";
import { buildHandoffLink } from "@/lib/questionnaire-handoff";
import { turnstileSiteKey } from "@/lib/turnstile";
import { guardPublicRate, guardSubmit, parseClientSignals, requestSignals, toTouch, touchSchema, visitorIdOf } from "../public-dto";

export const OPTIONS = preflight;

const FIELDS = [
  "name", "email", "phone", "document", "birthDate", "nationality", "maritalStatus",
  "profession", "rg", "addressLine", "addressNumber", "complement", "neighborhood",
  "city", "state", "zip", "driverLicense", "driverLicenseIssuedAt", "driverLicenseValidUntil",
] as const;

/** A phone photo of a document is a few MB; a CNH-e PDF is small. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_OTHER_FILES = 3;
const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
};

/**
 * GET /api/v1/public/pre-registration → {companyName, options{maritalStatus,
 * defaultNationality}, turnstileSiteKey}: what the /pre-cadastro form needs before sending.
 */
export const GET = apiRoute(async (req) => {
  guardPublicRate(req, "public:pre-registration", 60);
  const company = await container.company.getCurrent().catch(() => null);
  return NextResponse.json({
    companyName: company?.tradeName || "Pista Livre",
    options: { maritalStatus: MARITAL_STATUSES, defaultNationality: DEFAULT_NATIONALITY },
    turnstileSiteKey: turnstileSiteKey(),
  });
});

/** A file of the form, checked by its BYTES (image or PDF), with a name that says what it is. */
async function readFile(form: FormData, key: string, label: string): Promise<UploadedFile | null> {
  const file = form.get(key);
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_FILE_BYTES) {
    throw new ApiError("VALIDATION_ERROR", 422, `${label}: arquivo acima de 10 MB`, { [key]: "Arquivo acima de 10 MB" });
  }
  const body = Buffer.from(await file.arrayBuffer());
  const type = sniffAttachmentType(body);
  if (type === "heic") {
    throw new ApiError("VALIDATION_ERROR", 422, `${label}: foto em HEIC (iPhone). Envie em JPG ou PDF.`, {
      [key]: "Foto em HEIC: no iPhone, Ajustes › Câmera › Formatos › Mais compatível",
    });
  }
  if (!type) {
    throw new ApiError("VALIDATION_ERROR", 422, `${label}: envie uma foto (JPG, PNG) ou um PDF`, {
      [key]: "Envie uma foto (JPG, PNG) ou um PDF",
    });
  }
  const base = file.name.replace(/\.[^./\\]+$/, "").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 60);
  return { filename: `${base || label}.${EXTENSION[type]}`, contentType: type, body };
}

/**
 * POST /api/v1/public/pre-registration (multipart, no login): the customer's
 * data — the same fields as the questionnaire's registration, with address,
 * marital status, profession and a valid CNH REQUIRED — plus `cnhFile` and
 * `proofOfAddressFile` (required) and up to 3 `otherFiles`. Optional: `ref`
 * (campaign code), `first`/`last` (touch JSON), `signals` (browser JSON, see
 * clientSignalsSchema) and `website` (honeypot).
 * → 201 {whatsappUrl | null}. Creates the lead + the customer (or reuses one
 * by CPF without overwriting), files the documents; the Asaas is not touched.
 */
export const POST = apiRoute(async (req) => {
  const form = await req.formData().catch(() => {
    throw new ApiError("VALIDATION_ERROR", 422, "Envie o formulário do pré-cadastro");
  });
  const text = (key: string) => String(form.get(key) ?? "").trim();
  // Honeypot: a bot filled the hidden field. Same answer, nothing created.
  if (text("website")) return NextResponse.json({ whatsappUrl: null }, { status: 201 });
  const { silent } = await guardSubmit(req, {
    bucket: "public:start",
    kind: "start",
    visitorId: visitorIdOf(form.get("signals")),
    human: true,
    turnstileToken: text("turnstileToken") || null,
  });
  // Blocked by the team: the same answer as the honeypot, nothing created.
  if (silent) return NextResponse.json({ whatsappUrl: null }, { status: 201 });

  const cnh = await readFile(form, "cnhFile", "CNH");
  const proofOfAddress = await readFile(form, "proofOfAddressFile", "Comprovante de residência");
  const missing: Record<string, string> = {};
  if (!cnh) missing.cnhFile = "Envie a foto ou o PDF da CNH";
  if (!proofOfAddress) missing.proofOfAddressFile = "Envie o comprovante de residência";
  if (Object.keys(missing).length) {
    throw new ApiError("VALIDATION_ERROR", 422, "Faltam documentos", missing);
  }
  const others: UploadedFile[] = [];
  for (const entry of form.getAll("otherFiles").slice(0, MAX_OTHER_FILES + 1)) {
    if (others.length >= MAX_OTHER_FILES) {
      throw new ApiError("VALIDATION_ERROR", 422, `No máximo ${MAX_OTHER_FILES} documentos extras`, {
        otherFiles: `No máximo ${MAX_OTHER_FILES} arquivos`,
      });
    }
    const one = new FormData();
    one.set("f", entry);
    const file = await readFile(one, "f", "documento");
    if (file) others.push(file);
  }

  const parseTouch = (key: string) => {
    try {
      const parsed = touchSchema.safeParse(JSON.parse(text(key) || "null"));
      return toTouch(parsed.success ? parsed.data : undefined);
    } catch {
      return toTouch(undefined);
    }
  };
  const now = new Date();
  const last = parseTouch("last");
  last.touchAt = now;
  const first = parseTouch("first");
  if (!first.touchAt) first.touchAt = now;

  const input = Object.fromEntries(FIELDS.map((key) => [key, text(key)])) as Record<(typeof FIELDS)[number], string>;
  const done = await container.questionnaire.submitPreRegistration(
    { desiredModelId: null, desiredVehicle: null, campaignCode: text("ref") || null, first, last },
    input,
    { cnh: cnh!, proofOfAddress: proofOfAddress!, others },
    todayCalendarInBrasilia(),
  );
  const session = await container.questionnaire.getSession(done.token).catch(() => null);
  await container.leadSignals.record(
    session?.leadId,
    "PRE_REGISTRATION",
    "PRE_REGISTRATION",
    requestSignals(req.headers),
    parseClientSignals(form.get("signals")),
  );

  // Best effort: the registration is saved; the WhatsApp handoff is a bonus.
  const whatsappUrl = await container.questionnaire
    .handoff(done.token)
    .then((h) => buildHandoffLink(h).url)
    .catch(() => null);
  sweepSuspectsSoon();
  return NextResponse.json({ whatsappUrl }, { status: 201 });
});
