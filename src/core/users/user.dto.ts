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

export const createUserSchema = z.object({
  name: z.string().trim().min(1, "Nome é obrigatório").max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("E-mail inválido"),
  cpf,
  password: z.string().min(8, "A senha deve ter ao menos 8 caracteres"),
  role: z.enum(USER_ROLES, {
    errorMap: () => ({ message: "Perfil inválido" }),
  }),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(1, "Nome é obrigatório").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido"),
  cpf,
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

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
