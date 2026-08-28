import { z } from "zod";
import { USER_ROLES } from "./user.entity";

export const createUserSchema = z.object({
  name: z.string().trim().min(1, "Nome é obrigatório").max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("E-mail inválido"),
  password: z.string().min(8, "A senha deve ter ao menos 8 caracteres"),
  role: z.enum(USER_ROLES, {
    errorMap: () => ({ message: "Perfil inválido" }),
  }),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(1, "Nome é obrigatório").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido"),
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
