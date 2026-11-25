import { z } from "zod";
import { isValidCpf, onlyDigits } from "../shared/cpf";
import { USER_ROLES } from "./user.entity";

// Required going forward (the column stays nullable for legacy rows). Stored as
// bare digits; the UI masks it for display.
const cpf = z
  .string({ required_error: "CPF é obrigatório" })
  .trim()
  .min(1, "CPF é obrigatório")
  .refine(isValidCpf, "CPF inválido")
  .transform(onlyDigits);

// Optional calendar date: blank/absent becomes null, invalid fails validation.
const birthDate = z
  .union([z.string(), z.date()])
  .optional()
  .nullable()
  .transform((v) =>
    v === null || v === undefined || v === "" ? null : new Date(v),
  )
  .refine(
    (v) =>
      v === null ||
      (!Number.isNaN(v.getTime()) &&
        v.getTime() <= Date.now() &&
        v.getUTCFullYear() >= 1900),
    "Data de nascimento inválida",
  );

// Optional phone: blank → null; stored as digits (10–13 with the area code).
const phone = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? onlyDigits(v) : ""))
  .refine((v) => v === "" || (v.length >= 10 && v.length <= 13), "Telefone inválido")
  .transform((v) => v || null);

export const MAX_EXTRA_PHONES = 5;

// Other numbers of the same person. Blank entries are dropped; absent =
// undefined (the service keeps what is stored). Repeats are removed in the service.
const extraPhones = z
  .array(z.string().nullable())
  .optional()
  .transform((list) => list?.map((v) => (v ? onlyDigits(v) : "")).filter((v) => v !== ""))
  .refine((list) => !list || list.every((v) => v.length >= 10 && v.length <= 13), "Telefone inválido")
  .refine((list) => !list || list.length <= MAX_EXTRA_PHONES, `No máximo ${MAX_EXTRA_PHONES} outros telefones`);

export const createUserSchema = z.object({
  name: z.string().trim().min(1, "Nome é obrigatório").max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("E-mail inválido"),
  cpf,
  phone,
  extraPhones,
  birthDate,
  password: z.string().min(8, "A senha deve ter ao menos 8 caracteres"),
  role: z.enum(USER_ROLES, {
    errorMap: () => ({ message: "Perfil inválido" }),
  }),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(1, "Nome é obrigatório").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido"),
  cpf,
  phone,
  extraPhones,
  birthDate,
  role: z.enum(USER_ROLES, {
    errorMap: () => ({ message: "Perfil inválido" }),
  }),
});

export const updatePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Informe a senha atual"),
  newPassword: z.string().min(8, "A nova senha deve ter ao menos 8 caracteres"),
});

/** Who is changing (`actorId`) whose password (`targetId`). */
export interface UpdatePasswordInput extends z.infer<typeof updatePasswordSchema> {
  actorId: string;
  targetId: string;
}

// z.input (não z.infer): é o que o FORM manda — data como string, CPF mascarado
// — antes dos transforms do schema.
export type CreateUserInput = z.input<typeof createUserSchema>;
export type UpdateUserInput = z.input<typeof updateUserSchema>;
