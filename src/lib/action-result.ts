import { ZodError } from "zod";
import { isDomainError } from "@/core/shared/errors";

export interface ActionState {
  ok?: boolean;
  error?: string;
  /**
   * Nada foi feito: a action pede confirmação antes (ex.: já existe cobrança de
   * aluguel para o dia). O form reenvia com a confirmação marcada.
   */
  confirm?: string;
}

/**
 * Runs a server-action body and normalises thrown errors into an ActionState,
 * so every action reports failures consistently (DRY). Redirect errors thrown
 * by Next must propagate, so we only swallow domain/validation errors.
 */
export async function runAction(
  fn: () => Promise<void>,
): Promise<ActionState> {
  try {
    await fn();
    return { ok: true };
  } catch (error) {
    if (error instanceof ZodError) {
      return { error: error.issues[0]?.message ?? "Invalid input" };
    }
    if (isDomainError(error)) {
      return { error: error.message };
    }
    throw error;
  }
}
