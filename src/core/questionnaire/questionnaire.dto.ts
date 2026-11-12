import { z } from "zod";
import { createCustomerSchema } from "../customers/customer.dto";

/** Etapa 1 — perfil. Espelha o roteiro do SDR (apps, tempo, renda, objetivo). */
export const qualificationSchema = z.object({
  workApps: z.array(z.string().trim().max(40)).max(12).default([]),
  appsExperience: z
    .string()
    .trim()
    .min(1, "Diga há quanto tempo você trabalha com aplicativo"),
  incomeType: z.enum(["PRIMARY", "COMPLEMENTARY"], {
    errorMap: () => ({ message: "Escolha se é sua única renda ou complementar" }),
  }),
  wantsOwnVehicle: z.coerce.boolean(),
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
