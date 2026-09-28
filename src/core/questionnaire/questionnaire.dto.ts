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
