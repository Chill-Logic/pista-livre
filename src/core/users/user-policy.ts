import { ForbiddenError, ValidationError } from "../shared/errors";
import type { UserRole } from "./user.entity";

/**
 * Who is acting. Routes and AI tools pass it; the role rules live here, not in
 * each caller (each one used to check `role === "ADMIN"` its own way).
 */
export interface Actor {
  id: string;
  /** "ADMIN" | "AGENT" (a session carries it as text). */
  role: UserRole | string;
}

export const isAdmin = (actor: Pick<Actor, "role"> | null | undefined): boolean => actor?.role === "ADMIN";

/** ADMIN only (403 otherwise). */
export function assertAdmin(
  actor: Pick<Actor, "role"> | null | undefined,
  message = "Apenas administradores",
): void {
  if (!isAdmin(actor)) throw new ForbiddenError(message);
}

/** ADMIN, or the person themselves (403 otherwise). */
export function assertSelfOrAdmin(actor: Actor, targetId: string, message: string): void {
  if (!isAdmin(actor) && actor.id !== targetId) throw new ForbiddenError(message);
}

/**
 * The company never ends up without an administrator: nobody could manage
 * users, permissions or the AI anymore. `nextRole` null = the user is being
 * deleted. `admins` = how many administrators exist now (the target included).
 */
export function assertKeepsAnAdmin(current: { role: UserRole }, nextRole: UserRole | null, admins: number): void {
  if (current.role !== "ADMIN" || nextRole === "ADMIN" || admins > 1) return;
  throw new ValidationError(
    nextRole === null
      ? "Não é possível excluir o único administrador"
      : "Não é possível tirar o perfil de administrador do único administrador",
  );
}
