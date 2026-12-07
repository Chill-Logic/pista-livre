import { z } from "zod";
import { createCustomerSchema } from "../customers/customer.dto";

/** Código de "Ainda não trabalho com aplicativo" (APPS_EXPERIENCE_OPTIONS). */
export const NO_APPS_EXPERIENCE = "NONE";

/**
 * Texto que NEGA em vez de nomear um app ("Não trabalho em aplicativo",
 * "nenhum"). Já entrou pelo campo "Outro aplicativo" junto com Uber marcado.
 */
const NEGATION = /\b(n[aã]o|nenhum|nenhuma|nada|nunca|sem)\b/i;

/** Etapa 1 — perfil. Espelha o roteiro do SDR (apps, tempo, renda, objetivo). */
export const qualificationSchema = z
  .object({
    workApps: z.array(z.string().trim().max(40)).max(12).default([]),
    appsExperience: z
      .string()
      .trim()
      .min(1, "Diga há quanto tempo você trabalha com aplicativo"),
    incomeType: z.enum(["PRIMARY", "COMPLEMENTARY"], {
      errorMap: () => ({ message: "Escolha se é sua única renda ou complementar" }),
    }),
    wantsOwnVehicle: z.coerce.boolean(),
  })
  .superRefine((v, ctx) => {
    // As respostas precisam contar a mesma história: ou trabalha em algum app
    // (e diz há quanto tempo), ou ainda não trabalha (e não marca nenhum).
    const apps = v.workApps.filter(Boolean);
    const issue = (message: string) =>
      ctx.addIssue({ code: "custom", path: ["workApps"], message });
    if (apps.some((app) => NEGATION.test(app))) {
      issue(
        "Em “Outro aplicativo”, escreva só o nome do aplicativo. Se você ainda não trabalha com aplicativo, marque essa opção.",
      );
    } else if (apps.some((app) => app.replace(/[^\p{L}\p{N}]/gu, "").length < 2)) {
      issue("Escreva o nome do aplicativo.");
    } else if (v.appsExperience === NO_APPS_EXPERIENCE && apps.length > 0) {
      issue(
        "Você disse que ainda não trabalha com aplicativo: desmarque os aplicativos ou mude a resposta.",
      );
    } else if (v.appsExperience && v.appsExperience !== NO_APPS_EXPERIENCE && apps.length === 0) {
      issue(
        "Marque em quais aplicativos você trabalha, ou “Ainda não trabalho com aplicativo”.",
      );
    }
  });

export type QualificationInput = z.input<typeof qualificationSchema>;

/**
 * Etapa 3 — cadastro. Os mesmos campos do cadastro do staff (mesma validação de
 * CPF/e-mail), com a data de nascimento obrigatória aqui: o contrato precisa e é
 * o cliente quem está preenchendo. CNH é opcional — se vier completa, já
 * desbloqueia a geração do contrato.
 */
export const registrationSchema = createCustomerSchema
  .extend({
    // Aceita a string do <input type="date"> e vira Date de calendário.
    birthDate: z
      .union([z.string(), z.date()])
      .transform((v) => (typeof v === "string" ? new Date(v) : v))
      .refine(
        (v) => !Number.isNaN(v.getTime()),
        "Informe sua data de nascimento",
      ),
    driverLicense: z
      .string()
      .trim()
      .max(40)
      .optional()
      .transform((v) => (v && v.length ? v : null)),
    driverLicenseIssuedAt: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v && v.length ? v : null)),
    driverLicenseValidUntil: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v && v.length ? v : null)),
  })
  .refine(
    (v) =>
      v.birthDate.getTime() <= Date.now() && v.birthDate.getUTCFullYear() >= 1900,
    { message: "Data de nascimento inválida", path: ["birthDate"] },
  );

export type RegistrationInput = z.input<typeof registrationSchema>;
export type RegistrationData = z.output<typeof registrationSchema>;

/** What the rental contract prints about the customer, and what the pre-registration asks. */
const CONTRACT_FIELDS: [keyof RegistrationData, string][] = [
  ["maritalStatus", "Escolha seu estado civil"],
  ["profession", "Informe sua profissão"],
  ["zip", "Informe o CEP"],
  ["addressLine", "Informe a rua"],
  ["addressNumber", "Informe o número"],
  ["neighborhood", "Informe o bairro"],
  ["city", "Informe a cidade"],
  ["state", "Informe o estado (UF)"],
  ["driverLicense", "Informe o número da CNH"],
  ["driverLicenseIssuedAt", "Informe a data de emissão da CNH"],
  ["driverLicenseValidUntil", "Informe a validade da CNH"],
];

/**
 * Pré-cadastro (/pre-cadastro): the registration with everything the contract
 * needs made REQUIRED — address, marital status, profession and the CNH
 * (number, dates, and not expired, or the contract would be refused later).
 * `today` = the calendar day in Brasília (the caller resolves it).
 */
export const preRegistrationSchema = (today: Date) =>
  registrationSchema.superRefine((v, ctx) => {
    for (const [field, message] of CONTRACT_FIELDS) {
      const value = v[field];
      if (value == null || (typeof value === "string" && !value.trim())) {
        ctx.addIssue({ code: "custom", path: [field], message });
      }
    }
    if (v.driverLicenseValidUntil) {
      const until = new Date(`${v.driverLicenseValidUntil.slice(0, 10)}T00:00:00Z`);
      if (Number.isNaN(until.getTime())) {
        ctx.addIssue({ code: "custom", path: ["driverLicenseValidUntil"], message: "Data inválida" });
      } else if (until < today) {
        ctx.addIssue({
          code: "custom",
          path: ["driverLicenseValidUntil"],
          message: "Sua CNH está vencida: renove antes de alugar",
        });
      }
    }
  });
