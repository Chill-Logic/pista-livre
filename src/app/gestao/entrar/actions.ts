"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/lib/auth";
import { safeInternalPath } from "@/lib/safe-redirect";

export interface LoginState {
  error?: string;
}

export async function login(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  // Honour a deep link from the middleware, but keep staff inside /gestao.
  const next = safeInternalPath(formData.get("callbackUrl"), "/gestao");
  const redirectTo = next.startsWith("/gestao") ? next : "/gestao";

  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo,
    });
    return {};
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "E-mail ou senha inválidos" };
    }
    throw error;
  }
}
